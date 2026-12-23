// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { createLineup, createLineupChannel } from "../../engine/lineup/lineup";
import { customSource, starterSource } from "../../engine/lineup/lineup";
import { runSync } from "../../engine/stepping";
import { channelId } from "../../model/channelId";
import { canonicalId, type RuleSnapshot } from "../../model/types";
import { readRulesText } from "../../rules/reader";
import type { ChannelRules } from "../../rules/types";
import { channelDays } from "../../engine/lineup/channelDays";
import { episode, movie, series, snapshot } from "../../testing/snapshots";
import { draftToRules } from "../draftRules";
import { draftFromRules, type ChannelDraft } from "../channelDraft";
import { previewSteps, type PreviewRequest } from "../channelPreview";

// The cases of the reference's `ChannelPreviewsTest.kt` (Fire v1.0.0) for the pool, the picks and the layout; its caching and threading cases have no
// counterpart here.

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
