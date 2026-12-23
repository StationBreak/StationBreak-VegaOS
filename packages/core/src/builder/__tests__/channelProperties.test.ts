// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../model/channelId";
import { recipeOf, testCatalog } from "../../testing/catalogFixtures";
import { Src, rules } from "../../testing/snapshots";
import {
  createLineupChannel,
  customSource,
  leftoversSource,
  starterSource,
  unusableSource,
  type LineupChannel,
} from "../../engine/lineup/lineup";
import { exactMatcher, prefixMatcher } from "../../engine/lineup/theme";
import { readRulesText } from "../../rules/reader";
import type { ChannelRules } from "../../rules/types";
import { draftFromRules, keptInForce, type DraftSource } from "../channelDraft";
import {
  channelPropertiesOf,
  scheduleCodeOf,
  type ChannelWords,
} from "../channelProperties";
import { describeRules, playsRowsOf } from "../rulesDescription";

// The cases of the reference's `ChannelPropertiesTest.kt`, `RulesDescriptionTest.kt`, `PlaysRowsTest.kt` and the
// `fromRules` side of `DraftRulesTest.kt` that bear on the properties sheet (Fire v1.0.0).

function read(extra: object): ChannelRules {
  const result = readRulesText(
    JSON.stringify({
      formatVersion: 3,
      seed: "42",
      sources: [{ type: "genre", name: "Comedy" }],
      timing: { broadcastDay: { utcOffsetMinutes: 0, start: "06:00" } },
      ...extra,
    }),
  );
  // A filler the scheduler does not play yet is read as unsupported, with its rules.
  if (result.kind === "ok") return result.rules;
  if (result.kind === "unsupported" && result.rules) return result.rules;
  throw new Error(result.kind);
}

const collectionId = "00000000000000000000000000000005";

const mine = read({
  name: "Mine",
  sources: [
    { type: "genre", name: "Comedy" },
    { type: "collection", id: collectionId },
    { type: "studio", name: "acme" },
    { type: "yearRange", from: 1950, to: 1959 },
  ],
  exclusions: [{ type: "tag", name: "late" }],
  maxRating: "PG",
  ordering: { mode: "rotation", caps: { series: 2, film: 1 } },
  timing: {
    broadcastDay: { utcOffsetMinutes: 0, start: "04:00" },
    blockLength: 3,
    alignToGrid: false,
  },
  filters: {
    years: { from: 1990, to: 1999 },
    runtime: { minMinutes: 20, maxMinutes: 45 },
    kind: "episode",
    notGenres: ["Horror"],
    studios: ["acme"],
  },
});

const words: ChannelWords = {
  sourceLabels: async (sources) =>
    new Map(sources.map((s) => [s, `Label ${s.key}`])),
  studioNames: async (names) =>
    new Map(names.map((n) => [n, `Studio ${n.toUpperCase()}`])),
};

const catalog = testCatalog([
  {
    ...recipeOf("noir", 230),
    personality: "Rain on the glass.",
    theme: {
      anchors: [
        { kind: "collection", match: exactMatcher("Noir Classics") },
        { kind: "title", match: prefixMatcher("The Long") },
      ],
      themeStudios: [],
      format: null,
      animeOnly: false,
    },
  },
]);

function channel(
  source: LineupChannel["source"],
  number: number | null = 600,
): LineupChannel {
  return createLineupChannel({
    id: channelId("custom:mine"),
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state: "on",
    source,
    onSinceMs: 0n,
  });
}

const propertiesOf = (
  source: LineupChannel["source"],
  number?: number | null,
  lookups: ChannelWords = words,
) => channelPropertiesOf(channel(source, number), catalog, lookups);

describe("channel properties", () => {
  it("describes a custom channel in plain terms", async () => {
    const props = await propertiesOf(customSource(mine));
    const description = props.description!;

    expect(props.personality).toBeNull();
    expect(props.anchors).toEqual([]);
    expect(description.sources.map((s) => s.label)).toEqual([
      "Label Comedy",
      `Label ${collectionId}`,
    ]);
    expect(description.leaveOut.map((s) => s.label)).toEqual(["Label late"]);
    expect(description.ceiling).toBe("PG");
    expect(description.order).toEqual({ kind: "play", order: "rotation" });
    expect([description.seriesCap, description.filmCap]).toEqual([2, 1]);
    // The block length is the timing's, and blocks off the grid are no kept line.
    expect(description.kept).toEqual([
      { kind: "studioSource", name: "Studio ACME" },
      { kind: "years", from: 1950, to: 1959 },
      { kind: "otherSettings" },
    ]);
    expect(description.narrowing).toMatchObject({
      notGenres: ["Horror"],
      studios: ["Studio ACME"],
      yearFrom: 1990,
      yearTo: 1999,
      runtime: { min: 20, max: 45 },
      episodeRuntime: null,
      only: "shows",
    });
    expect(props.timing).toEqual({
      dayStart: "04:00",
      blockLength: 3,
      scheduleCode: scheduleCodeOf(42n),
    });
  });

  it("shows a themed starter's personality, anchors and kept order", async () => {
    const curated = read({ ordering: { mode: "curated" } });
    const props = await propertiesOf(
      starterSource({ recipeKey: "noir", edited: false, rules: curated }),
      230,
    );

    expect(props.personality).toBe("Rain on the glass.");
    expect(props.anchors).toEqual(["Noir Classics", "The Long"]);
    expect(props.description!.order).toEqual({
      kind: "kept",
      mode: "curated",
    });
    expect(props.description!.showsCaps).toBe(false);
    expect(props.timing!.blockLength).toBeNull();
  });

  it("gives a leftovers channel only its ceiling", async () => {
    const props = await propertiesOf(
      leftoversSource({ recipeKey: "retired", maxRating: "PG" }),
      99,
    );

    expect(props.description).toBeNull();
    expect(props.timing).toBeNull();
    expect(props.leftoversCeiling).toBe("PG");
    expect(playsRowsOf(null, [], props.leftoversCeiling)).toEqual([
      { kind: "never", items: [{ kind: "ratedAbove", rating: "PG" }] },
    ]);
    expect(playsRowsOf(null)).toEqual([]);
  });

  it("has nothing to show of an unreadable channel", async () => {
    const props = await propertiesOf(unusableSource("{}"));

    expect(props).toEqual({
      personality: null,
      description: null,
      anchors: [],
      timing: null,
      leftoversCeiling: null,
    });
  });

  it("shows the ceiling a moved starter airs under", async () => {
    const source = starterSource({
      recipeKey: "noir",
      edited: false,
      rules: rules([Src.genre("x")]),
    });

    expect((await propertiesOf(source, 50)).description!.ceiling).toBe("PG");
    expect((await propertiesOf(source, 80)).description!.ceiling).toBe("TV-14");
  });

  it("keeps the stored words when a lookup fails", async () => {
    const fail = async () => {
      throw new Error("unreachable");
    };
    const props = await propertiesOf(customSource(mine), 600, {
      sourceLabels: fail,
      studioNames: fail,
    });

    expect(props.description!.sources.map((s) => s.label)).toEqual([
      "Comedy",
      collectionId,
    ]);
    expect(props.description!.narrowing.studios).toEqual(["acme"]);
  });

  it("lists the rows in the sheet's order", async () => {
    const { description } = await propertiesOf(customSource(mine));

    expect(playsRowsOf(description, ["Noir"]).map((r) => r.kind)).toEqual([
      "genres",
      "collections",
      "studios",
      "years",
      "always",
      "never",
    ]);
  });

  it("pins the schedule code, so two TVs never disagree", () => {
    expect(scheduleCodeOf(42n)).toBe("07EE-7E07");
    expect(scheduleCodeOf(43n)).not.toBe("07EE-7E07");
  });
});

describe("the draft of a channel's rules", () => {
  const labelOf = (s: { key: string }) => s.key;

  it("keeps an uncapped shuffle until both caps are chosen", () => {
    const draft = draftFromRules(read({}), labelOf);

    expect([draft.seriesCap, draft.filmCap]).toEqual([null, null]);
    expect(keptInForce(draft)).toContainEqual({ kind: "noCaps" });
    expect(
      keptInForce({ ...draft, seriesCap: 2, filmCap: 2 }),
    ).not.toContainEqual({ kind: "noCaps" });
  });

  it("keeps a short day until caps are written, and a kept order until one is chosen", () => {
    const draft = draftFromRules(
      read({
        ordering: { mode: "chronological" },
        timing: {
          broadcastDay: { utcOffsetMinutes: 0, start: "06:00" },
          epochHours: 12,
          alignToGrid: false,
        },
      }),
      labelOf,
    );
    const short = { kind: "epochHours", hours: 12 };
    const order = { kind: "order", mode: "chronological" };

    expect(draft.order).toBeNull();
    expect(keptInForce(draft)).toEqual([order, short]);
    expect(keptInForce({ ...draft, order: "shuffle" })).toEqual([]);
  });
});

// The same inputs as `PlaysRowsTest.theRowsComeInTheSheetsOrderEachWithAnythingInIt`.
it("lists every row with its items, in the sheet's order", () => {
  const source = (kind: DraftSource["kind"], label: string): DraftSource => ({
    kind,
    key: label,
    label,
  });
  const names = (...texts: string[]) =>
    texts.map((text) => ({ kind: "name", text }));
  const rows = playsRowsOf(
    {
      sources: [
        source("library", "Films"),
        source("show", "Stargate"),
        source("collection", "Star Trek"),
        source("genre", "Comedy"),
        source("tag", "Cosy"),
        source("pick", "Heat"),
      ],
      leaveOut: [source("tag", "Late")],
      kept: [
        { kind: "studioSource", name: "Acme" },
        { kind: "years", from: 1990, to: 1999 },
        { kind: "studioExclusion", name: "Bad Films" },
      ],
      narrowing: {
        genres: ["Narrowed"],
        notGenres: [],
        tags: [],
        studios: [],
        yearFrom: null,
        yearTo: null,
        runtime: null,
        episodeRuntime: null,
        movieRuntime: null,
        only: null,
      },
      ceiling: "PG",
      order: { kind: "play", order: "shuffle" },
      showsCaps: false,
      seriesCap: null,
      filmCap: null,
    },
    ["Noir"],
  );

  expect(rows).toEqual([
    { kind: "genres", items: names("Comedy") },
    { kind: "tags", items: names("Cosy") },
    { kind: "collections", items: names("Star Trek") },
    { kind: "shows", items: names("Stargate") },
    { kind: "titles", items: names("Heat") },
    { kind: "libraries", items: names("Films") },
    { kind: "studios", items: names("Acme") },
    { kind: "years", items: [{ kind: "years", from: 1990, to: 1999 }] },
    { kind: "always", items: names("Noir") },
    {
      kind: "never",
      items: [
        ...names("Late", "Bad Films"),
        { kind: "ratedAbove", rating: "PG" },
      ],
    },
  ]);
});

describe("what the builder cannot show", () => {
  // Rules the builder writes itself: capped shuffle, 06:00, back to back. Nothing is kept.
  const plain = {
    ordering: { mode: "shuffle", caps: { series: 3, film: 1 } },
    timing: {
      broadcastDay: { utcOffsetMinutes: 0, start: "06:00" },
      alignToGrid: false,
    },
  };
  const keptOf = (extra: object) =>
    draftFromRules(read({ ...plain, ...extra }), (s) => s.key).kept;
  const other = [{ kind: "otherSettings" }];

  it("keeps nothing of the builder's own rules, the adult mark included", () => {
    expect(keptOf({})).toEqual([]);
    expect(keptOf({ stationbreakAdult: true })).toEqual([]);
  });

  it("says other settings for each thing it would write differently", () => {
    expect(keptOf({ unknownField: 1 })).toEqual(other);
    expect(
      keptOf({ sources: [{ type: "genre", name: "A", extra: 1 }] }),
    ).toEqual(other);
    expect(
      keptOf({ exclusions: [{ type: "yearRange", from: 1950, to: 1959 }] }),
    ).toEqual(other);
    expect(
      keptOf({ ordering: { ...plain.ordering, repeatGapMinutes: 60 } }),
    ).toEqual(other);
    expect(keptOf({ filler: { mode: "none" } })).toEqual(other);
    expect(
      keptOf({ filters: { runtime: { episode: { minMinutes: 20 } } } }),
    ).toEqual(other);
  });

  it("names a studio exclusion, filler and the grid", () => {
    expect(keptOf({ exclusions: [{ type: "studio", name: "acme" }] })).toEqual([
      { kind: "studioExclusion", name: "acme" },
    ]);
    expect(
      keptOf({
        filler: { mode: "padToGrid", source: { type: "tag", name: "f" } },
      }),
    ).toEqual([{ kind: "filler" }]);
    expect(
      keptOf({ timing: { broadcastDay: plain.timing.broadcastDay } }),
    ).toEqual([{ kind: "backToBackOff" }]);
  });

  it("shows no caps for In order", () => {
    const rules = read({ ...plain, ordering: { mode: "inOrder" } });
    const draft = draftFromRules(rules, (s) => s.key);

    expect(describeRules(rules, draft).showsCaps).toBe(false);
  });
});

describe("the description of what narrows and caps", () => {
  const describedOf = (extra: object) => {
    const rules = read(extra);
    return describeRules(
      rules,
      draftFromRules(rules, (s) => s.key),
    );
  };

  it("shows no limit for a kept uncapped shuffle", () => {
    const { seriesCap, filmCap, kept } = describedOf({});

    expect([seriesCap, filmCap]).toEqual([null, null]);
    expect(kept).toContainEqual({ kind: "noCaps" });
  });

  it("reads tags, each kind's runtime and films only from the rules", () => {
    const { narrowing } = describedOf({
      filters: {
        tags: ["cosy"],
        kind: "movie",
        runtime: {
          episode: { minMinutes: 20 },
          movie: { maxMinutes: 90 },
        },
      },
    });

    expect(narrowing).toMatchObject({
      tags: ["cosy"],
      only: "films",
      runtime: null,
      episodeRuntime: { min: 20, max: null },
      movieRuntime: { min: null, max: 90 },
    });
  });

  it.each(["graceHours", "gridMinutes", "minRuntimeSeconds"])(
    "says other settings for a %s of its own",
    (field) => {
      const { kept } = describedOf({
        timing: {
          broadcastDay: { utcOffsetMinutes: 0, start: "06:00" },
          [field]: field === "graceHours" ? 2 : 60,
        },
      });

      expect(kept).toContainEqual({ kind: "otherSettings" });
    },
  );
});

describe("a viewer's own channel", () => {
  it("gets no hidden cap in a young band", async () => {
    const uncapped = read({});
    const props = await propertiesOf(customSource(uncapped), 55);

    expect(props.description!.ceiling).toBeNull();
  });

  it("spells a studio it leaves out as the library does", async () => {
    const rules = read({ exclusions: [{ type: "studio", name: "acme" }] });
    const { description } = await propertiesOf(customSource(rules));

    expect(description!.kept).toContainEqual({
      kind: "studioExclusion",
      name: "Studio ACME",
    });
  });
});
