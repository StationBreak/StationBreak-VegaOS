// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { createLineup, createLineupChannel } from "../../engine/lineup/lineup";
import { customSource, starterSource } from "../../engine/lineup/lineup";
import { runAsync, runSync, StepsCancelled } from "../../engine/stepping";
import { LineupEdits } from "../../engine/lineup/lineupEdits";
import { channelId } from "../../model/channelId";
import { canonicalId, type RuleSnapshot } from "../../model/types";
import { readRulesText } from "../../rules/reader";
import type { ChannelRules } from "../../rules/types";
import { channelDays } from "../../engine/lineup/channelDays";
import {
  collection,
  episode,
  movie,
  series,
  snapshot,
} from "../../testing/snapshots";
import {
  createChannel,
  openChannel,
  saveChannel,
  type BuildPlan,
} from "../channelBuild";
import { draftToRules } from "../draftRules";
import {
  draftFromRules,
  type ChannelDraft,
  type DraftSource,
} from "../channelDraft";
import { tierNormalised } from "../draftProblems";
import { previewSteps, type PreviewRequest } from "../channelPreview";

// The cases of the reference's `ChannelPreviewsTest.kt` (Fire v1.0.0) for the pool, the picks and the layout; its
// snapshot-cache and caller-thread cases have no counterpart here. "What it then airs" goes through the builder's
// create and save plans.

const id = (n: number) => canonicalId(n.toString(16).padStart(32, "0"));
const HOUR = 3_600_000n;
const NOON = 1_750_000_000_000n;

const film = (n: number, genre = "Comedy", rating = "G") => ({
  ...movie(id(n), { genres: [genre], rating, runtimeMs: 2n * HOUR }),
  name: `Film ${n}`,
});

const library = snapshot({
  items: [1, 2, 3, 4, 5, 6, 7]
    .map((n) => film(n))
    .concat(film(8, "Horror", "R")),
});

function draft(change: Partial<ChannelDraft> = {}): ChannelDraft {
  return {
    name: "Mine",
    sources: [{ kind: "genre", key: "Comedy", label: "Comedy" }],
    leaveOut: [],
    filters: {
      genres: [],
      yearFrom: null,
      yearTo: null,
      minMinutes: null,
      maxMinutes: null,
      only: null,
      maxRating: null,
    },
    order: "shuffle",
    seriesCap: 3,
    filmCap: 1,
    kept: [],
    tier: null,
    number: null,
    numberChosen: false,
    seed: 42n,
    adult: false,
    ...change,
  };
}

function rulesOf(extra: object = {}): ChannelRules {
  const result = readRulesText(
    JSON.stringify({
      formatVersion: 3,
      seed: "7",
      sources: [{ type: "genre", name: "Comedy" }],
      timing: { broadcastDay: { utcOffsetMinutes: 0, start: "06:00" } },
      ...extra,
    }),
  );
  if (result.kind !== "ok") throw new Error(result.kind);
  return result.rules;
}

const lineupChannel = (
  key: string,
  number: number,
  source: ReturnType<typeof customSource | typeof starterSource>,
) =>
  createLineupChannel({
    id: channelId(key),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source,
    onSinceMs: 0n,
  });

const lineup = createLineup({
  serverId: id(100),
  userId: id(101),
  catalogVersion: 34,
  utcOffsetMinutes: 0,
  finalised: true,
  channels: [
    lineupChannel("custom:a", 600, customSource(rulesOf())),
    lineupChannel(
      "starter:after-hours",
      500,
      starterSource({
        recipeKey: "after-hours",
        edited: false,
        rules: rulesOf(),
      }),
    ),
  ],
});

function preview(
  change: Partial<PreviewRequest> = {},
  read: (cutoffMs: bigint) => RuleSnapshot = () => library,
) {
  return runSync(
    previewSteps({
      draft: draft(),
      editing: null,
      origin: null,
      lineup,
      atMs: NOON,
      readSnapshot: read,
      adultAllowed: false,
      ...change,
    }),
  );
}

describe("previewSteps", () => {
  it("counts the pool and lists what airs next", () => {
    const result = preview();
    if (result.kind !== "ready") throw new Error(result.kind);
    expect(result.itemCount).toBe(7);
    expect(result.totalRuntimeMinutes).toBe(7 * 120);
    expect(result.next).toHaveLength(12);
    expect(result.next[0].name).toMatch(/^Film /);
    expect(result.next[0].minutes).toBe(120);
    expect(result.skipped).toEqual([]);
  });

  it("uses the draft's seed", () => {
    const names = (seed: bigint) => {
      const result = preview({ draft: draft({ seed }) });
      return result.kind === "ready" ? result.next.map((i) => i.name) : [];
    };
    expect(names(42n)).toEqual(names(42n));
    expect(names(42n)).not.toEqual(names(43n));
  });

  it("says nothing fits, after one read", () => {
    let reads = 0;
    const result = preview(
      {
        draft: draft({
          sources: [{ kind: "genre", key: "Western", label: "Western" }],
        }),
      },
      () => (reads++, library),
    );
    expect(result).toEqual({ kind: "nothingFits", skipped: [] });
    expect(reads).toBe(1);
  });

  it("lists the pick a kids channel leaves out", () => {
    const result = preview({
      draft: draft({
        tier: "tots",
        sources: [
          { kind: "genre", key: "Comedy", label: "Comedy" },
          { kind: "pick", key: id(8), label: "Scary" },
        ],
      }),
    });
    if (result.kind === "unavailable") throw new Error(result.kind);
    expect(result.skipped).toEqual([
      { label: "Scary", reason: "notMadeForKids" },
    ]);
  });

  it("is unavailable, not empty, when it cannot be worked out", () => {
    const failing = () => {
      throw new Error("no library");
    };
    expect(preview({}, failing)).toEqual({ kind: "unavailable" });
    expect(preview({ editing: channelId("custom:gone") }).kind).toBe(
      "unavailable",
    );
    const kept = draftFromRules(
      rulesOf({ ordering: { mode: "chronological" } }),
      (s) => s.key,
    );
    expect(preview({ draft: kept }).kind).toBe("unavailable");
  });

  it("previews an edit of a custom channel and a copy of it", () => {
    const a = channelId("custom:a");
    expect(preview({ editing: a }).kind).toBe("ready");
    expect(preview({ origin: a }).kind).toBe("ready");
  });

  it("makes no copy of an adult channel without Pro", () => {
    const origin = channelId("starter:after-hours");
    expect(preview({ origin }).kind).toBe("unavailable");
    expect(preview({ origin, adultAllowed: true }).kind).toBe("ready");
  });

  it("airs nothing a kids channel's hold leaves out", () => {
    const sources = [
      { kind: "genre", key: "Children", label: "Children" },
      { kind: "genre", key: "Horror", label: "Horror" },
    ] as const;
    const family = snapshot({
      items: [1, 2, 3]
        .map((n) => film(n, "Children"))
        .concat(film(8, "Horror", "R")),
    });
    const open = preview({ draft: draft({ sources }) }, () => family);
    const held = preview(
      { draft: draft({ sources, tier: "tots" }) },
      () => family,
    );
    if (open.kind !== "ready" || held.kind !== "ready") throw new Error();
    expect(open.itemCount).toBe(4);
    expect(held.itemCount).toBe(3);
    expect(held.next.map((i) => i.name)).not.toContain("Film 8");
  });

  it("skips an R pick on a teens channel", () => {
    const result = preview({
      draft: draft({
        tier: "teens",
        sources: [{ kind: "pick", key: id(8), label: "Scary" }],
      }),
    });
    expect(result).toEqual({
      kind: "nothingFits",
      skipped: [{ label: "Scary", reason: "notMadeForKids" }],
    });
  });

  it("previews what the lineup then airs, from the one on air", () => {
    const rules = draftToRules(draft(), 0, { kind: "new", carry: null });
    const held = createLineup({
      ...lineup,
      channels: [lineupChannel("custom:b", 601, customSource(rules))],
    });
    const [aired] = channelDays(held, NOON, () => library, {
      extrasFromMs: 0n,
    });
    const expected = aired.day.blocks.flatMap((block) =>
      block.endMs > NOON && block.content.kind === "Program"
        ? [block.content.itemId]
        : [],
    );
    const result = preview({ lineup: held, editing: channelId("custom:b") });
    if (result.kind !== "ready") throw new Error(result.kind);
    expect(expected.length).toBeGreaterThan(1);
    expect(result.next.map((i) => i.id).slice(0, expected.length)).toEqual(
      expected,
    );
  });

  it("leaves extras out and names episodes by their series", () => {
    const show = { ...series(id(50), {}), name: "Show" };
    const one = episode(id(51), id(50), { runtimeMs: HOUR });
    const clip = { ...film(52), name: "Trailer" };
    const short = {
      ...clip,
      item: { ...clip.item, runtimeMs: 30_000n },
    };
    const held = snapshot({
      items: [
        {
          ...one,
          name: "Pilot",
          item: { ...one.item, seasonNumber: 1, episodeNumber: 2 },
        },
        short,
      ],
      series: [show],
    });
    const result = preview(
      {
        draft: draft({
          sources: [
            { kind: "show", key: id(50), label: "Show" },
            { kind: "pick", key: id(52), label: "Trailer" },
          ],
        }),
      },
      () => held,
    );
    if (result.kind !== "ready") throw new Error(result.kind);
    expect(result.itemCount).toBe(1);
    expect(result.next[0]).toMatchObject({
      name: "Pilot",
      seriesName: "Show",
      season: 1,
      episode: 2,
      minutes: 60,
    });
  });

  it("says a kids pick is above the rating, and lists a PG ceiling's", () => {
    const held = snapshot({ items: [film(9, "Children", "R")] });
    const pick = { kind: "pick", key: id(9), label: "Late" } as const;
    const above = [{ label: "Late", reason: "aboveKidsRating" }];
    for (const change of [
      { tier: "tots" as const },
      { filters: { ...draft().filters, maxRating: "PG" } },
    ]) {
      const result = preview(
        { draft: draft({ ...change, sources: [pick] }) },
        () => held,
      );
      expect(result).toEqual({ kind: "nothingFits", skipped: above });
    }
  });

  it("goes on into the next day, as the lineup airs it", () => {
    const rules = draftToRules(draft(), 0, { kind: "new", carry: null });
    const held = createLineup({
      ...lineup,
      channels: [lineupChannel("custom:b", 601, customSource(rules))],
    });
    const on = (atMs: bigint) =>
      channelDays(held, atMs, () => library, { extrasFromMs: 0n })[0];
    const late = on(NOON).epochEndMs - 1n;
    const programs = (atMs: bigint, from: bigint) =>
      on(atMs).day.blocks.flatMap((block) =>
        block.endMs > from && block.content.kind === "Program"
          ? [block.content.itemId]
          : [],
      );
    const expected = [
      ...programs(late, late),
      ...programs(late + 1n, late + 1n),
    ].slice(0, 12);
    const result = preview({
      lineup: held,
      editing: channelId("custom:b"),
      atMs: late,
    });
    if (result.kind !== "ready") throw new Error(result.kind);
    expect(result.next.map((i) => i.id)).toEqual(expected);
  });

  it("previews no copy of a marked custom channel without Pro", () => {
    const marked = lineupChannel(
      "custom:adult",
      602,
      customSource(rulesOf({ stationbreakAdult: true })),
    );
    const held = createLineup({ ...lineup, channels: [marked] });
    const origin = channelId("custom:adult");
    expect(preview({ lineup: held, origin }).kind).toBe("unavailable");
    expect(preview({ lineup: held, origin, adultAllowed: true }).kind).toBe(
      "ready",
    );
  });
});

describe("previewSteps against what create and save then air", () => {
  const A = channelId("custom:a");

  const holding = (...channels: ReturnType<typeof lineupChannel>[]) =>
    createLineup({ ...lineup, channels });

  const applied = (plan: BuildPlan, on: typeof lineup) => {
    if (plan.kind !== "edit") throw new Error(plan.reason.kind);
    const outcome = LineupEdits.apply(on, plan.edit, 1n, 2n);
    if (outcome.kind !== "applied") throw new Error(outcome.refusal.kind);
    return { lineup: outcome.lineup, id: plan.id };
  };

  const create = (
    made: ChannelDraft,
    on = holding(),
    origin = null as null | typeof A,
  ) =>
    applied(
      createChannel({
        lineup: on,
        draft: made,
        origin,
        newId: id(200),
        pro: true,
      }),
      on,
    );

  const save = (made: ChannelDraft, on: typeof lineup, key: typeof A) =>
    applied(saveChannel(on, key, made, true), on);

  const opened = (on: typeof lineup, key: typeof A, copy: boolean) => {
    const result = openChannel({
      lineup: on,
      id: key,
      copy,
      pro: true,
      seed: 99n,
      labelOf: (source) => source.key,
    });
    if (result.kind !== "opened") throw new Error(result.kind);
    return { ...result.draft, name: "Mine" };
  };

  // The first programs the channel `key` airs from `atMs`, as the lineup lays its days out.
  const airs = (
    on: typeof lineup,
    key: typeof A,
    read: (cutoffMs: bigint) => RuleSnapshot,
    atMs = NOON,
  ) => {
    const found = channelDays(on, atMs, read, { extrasFromMs: 0n }).find(
      (c) => c.channel.id.value === key.value,
    );
    if (found === undefined) throw new Error("not on the lineup");
    return found.day.blocks.flatMap((block) =>
      block.endMs > atMs && block.content.kind === "Program"
        ? [block.content.itemId]
        : [],
    );
  };

  const idsOf = (result: ReturnType<typeof preview>) => {
    if (result.kind !== "ready") throw new Error(result.kind);
    return result.next.map((i) => i.id);
  };

  // What is previewed starts with all the channel then airs today (up to the preview's length).
  function expectAired(shown: readonly string[], aired: readonly string[]) {
    expect(aired.length).toBeGreaterThan(1);
    expect(shown.length).toBeGreaterThan(1);
    expect(shown.slice(0, aired.length)).toEqual(aired.slice(0, shown.length));
  }

  const films = (
    count: number,
    runtimeMs: bigint,
    genre = "Comedy",
    createdAtMs = 0n,
    from = 1,
  ) =>
    Array.from({ length: count }, (_, i) => {
      const made = film(from + i, genre);
      return { ...made, item: { ...made.item, runtimeMs, createdAtMs } };
    });

  const show = (n: number, year: number, episodes: number) =>
    Array.from({ length: episodes }, (_, i) => {
      const made = episode(id(n * 16 + i + 1), id(n), { runtimeMs: HOUR / 2n });
      return {
        ...made,
        item: {
          ...made.item,
          seasonNumber: 1,
          episodeNumber: i + 1,
          premiereDate: `${year}-01-0${i + 1}`,
        },
      };
    });

  const twoShows = snapshot({
    items: [...show(0x51, 2010, 6), ...show(0x52, 2000, 6)],
    series: [series(id(0x51)), series(id(0x52))],
  });
  const showSources: DraftSource[] = [
    { kind: "show", key: id(0x51), label: "Newer" },
    { kind: "show", key: id(0x52), label: "Older" },
  ];

  // Films of 100 minutes, so a day has a remainder to gather or spread; 12:41, during the fifth film.
  const long = snapshot({ items: films(7, 100n * 60_000n) });
  const AT = BigInt(Date.UTC(2026, 9, 19, 12, 41));
  const gathered = rulesOf({
    formatVersion: 1,
    timing: {
      alignToGrid: false,
      broadcastDay: { utcOffsetMinutes: 0, start: "06:00" },
    },
  });

  it("keeps an edit's version and spreads a new channel", () => {
    const on = holding(lineupChannel(A.value, 620, customSource(gathered)));
    const made = opened(on, A, false);
    const asEdit = idsOf(
      preview({ draft: made, lineup: on, editing: A, atMs: AT }, () => long),
    );
    const asNew = idsOf(
      preview({ draft: made, lineup: on, origin: A, atMs: AT }, () => long),
    );
    expect(asEdit.slice(0, 5)).not.toEqual(asNew.slice(0, 5));
    // Create carries the channel's own rules.
    const created = create(made, on, A);
    expectAired(
      asNew,
      airs(created.lineup, created.id, () => long, AT),
    );
    const saved = save(made, on, A);
    expectAired(
      asEdit,
      airs(saved.lineup, A, () => long, AT),
    );
  });

  it("previews a starter copy with its kept order", () => {
    const key = channelId("starter:dramas");
    const source = starterSource({
      recipeKey: "dramas",
      edited: false,
      rules: rulesOf({
        sources: [
          { type: "series", id: id(0x51) },
          { type: "series", id: id(0x52) },
        ],
        ordering: { mode: "randomInOrder" },
      }),
    });
    const on = holding(lineupChannel(key.value, 230, source));
    const made = opened(on, key, true);
    const read = () => twoShows;
    const shown = idsOf(
      preview({ draft: made, lineup: on, origin: key }, read),
    );
    const created = create(made, on, key);
    expectAired(shown, airs(created.lineup, created.id, read));
  });

  it("previews an edit of a custom channel as save then airs it", () => {
    const rules = rulesOf({
      sources: [
        { type: "series", id: id(0x51) },
        { type: "series", id: id(0x52) },
      ],
      ordering: { mode: "randomInOrder" },
    });
    const on = holding(lineupChannel(A.value, 620, customSource(rules)));
    const made = opened(on, A, false);
    const read = () => twoShows;
    const shown = idsOf(preview({ draft: made, lineup: on, editing: A }, read));
    expectAired(shown, airs(save(made, on, A).lineup, A, read));
  });

  const inCollections = snapshot({
    items: films(8, 2n * HOUR, "A"),
    collections: [
      collection(id(0xc1), { movies: [1, 2, 3, 4].map(id) }),
      collection(id(0xc2), { movies: [5, 6, 7, 8].map(id) }),
    ],
    collectionsSynced: true,
  });
  const box = (n: number) =>
    ({ kind: "collection", key: id(n), label: "Box" }) as const;

  it.each([
    [
      "Rotation of two collections",
      draft({ order: "rotation", sources: [box(0xc1), box(0xc2)] }),
      inCollections,
    ],
    [
      "capped Shuffle with a film collection",
      draft({
        sources: [{ kind: "genre", key: "A", label: "A" }, box(0xc1)],
        seed: 9n,
      }),
      inCollections,
    ],
    [
      "capped Shuffle of episodes",
      draft({ sources: showSources, seed: 6n }),
      twoShows,
    ],
    ["In order", draft({ sources: showSources, order: "inOrder" }), twoShows],
  ])("previews %s as it then airs", (_name, made, held) => {
    const read = () => held;
    const shown = idsOf(preview({ draft: made, lineup: holding() }, read));
    const created = create(made);
    expectAired(shown, airs(created.lineup, created.id, read));
  });

  it("takes a next-epoch item's runtime from that epoch's day", () => {
    // Added after today's cut-off and before tomorrow's: in tomorrow's pool only, and half as long again.
    const added = BigInt(Date.UTC(2026, 9, 19, 14));
    const items = [
      ...films(7, 2n * HOUR),
      ...films(5, 3n * HOUR, "Comedy", added, 20),
    ];
    const read = (cutoffMs: bigint) =>
      snapshot({ items: items.filter((e) => e.item.createdAtMs <= cutoffMs) });
    const result = preview(
      { atMs: BigInt(Date.UTC(2026, 9, 20, 5, 50)), lineup: holding() },
      read,
    );
    if (result.kind !== "ready") throw new Error(result.kind);
    const later = result.next.filter((i) => i.id >= id(20));
    expect(later.length).toBeGreaterThan(0);
    expect(later.map((i) => i.minutes)).toEqual(later.map(() => 180));
    expect(result.itemCount).toBe(7);
  });

  const cartoons = snapshot({
    items: ["G", "PG", "R"].map((rating, i) => {
      const made = film(i + 1, "Animation", rating);
      return {
        ...made,
        genres: i < 2 ? ["Animation", "Kids"] : ["Animation", "Drama"],
      };
    }),
  });
  const animation: DraftSource[] = [
    { kind: "genre", key: "Animation", label: "Animation" },
  ];

  it("previews an edit of a migrated kids channel as kids only", () => {
    const key = channelId("starter:lights-out");
    const rules = rulesOf({
      sources: [{ type: "genre", name: "Animation" }],
    });
    const on = holding(lineupChannel(key.value, 150, customSource(rules)));
    const made = opened(on, key, false);
    expect(made.tier).toBe("tots");
    const held = snapshot({
      items: [
        { ...film(1, "Animation", "G"), genres: ["Animation", "Kids"] },
        { ...film(2, "Animation", "PG-13"), genres: ["Animation", "Kids"] },
        { ...film(3, "Animation", "G"), genres: ["Animation", "Drama"] },
      ],
    });
    const shown = idsOf(
      preview({ draft: made, lineup: on, editing: key }, () => held),
    );
    expect(new Set(shown)).toEqual(new Set([id(1)]));
  });

  it("previews a normalised kids ceiling the same, and as create airs it", () => {
    const loose = draft({
      tier: "tots",
      sources: animation,
      filters: { ...draft().filters, maxRating: "R" },
    });
    const normalised = tierNormalised(loose);
    expect(normalised.filters.maxRating).toBe("PG");
    const read = () => cartoons;
    const shown = idsOf(preview({ draft: loose, lineup: holding() }, read));
    expect(shown).toEqual(
      idsOf(preview({ draft: normalised, lineup: holding() }, read)),
    );
    const created = create(normalised);
    expectAired(shown, airs(created.lineup, created.id, read));
  });

  it("stops a cancelled paced preview before the next epoch is read", async () => {
    let reads = 0;
    const run = runAsync(
      previewSteps({
        draft: draft(),
        editing: null,
        origin: null,
        lineup: holding(),
        atMs: BigInt(Date.UTC(2026, 9, 20, 5, 50)),
        readSnapshot: () => (reads++, library),
        adultAllowed: false,
      }),
      {
        now: () => 0,
        pause: async () => undefined,
        // The viewer moves on while the first epoch is read.
        isLive: () => reads === 0,
      },
    );
    await expect(run).rejects.toThrow(StepsCancelled);
    expect(reads).toBe(1);
  });
});
