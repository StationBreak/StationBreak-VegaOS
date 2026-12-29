// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { splitmix64 } from "../../primitives/splitmix64";
import { readRulesText } from "../../rules/reader";
import type { ChannelRules } from "../../rules/types";
import { writeRules } from "../../rules/writer";
import { isAdultMarked } from "../../rules/adultMark";
import {
  draftFromRules,
  type ChannelDraft,
  type DraftSource,
} from "../channelDraft";
import { draftProblem } from "../draftProblems";
import { draftToRules, type RulesTarget } from "../draftRules";

// Cases ported from the reference's `DraftRulesTest.kt` and `DraftRulesV5Test.kt` (Fire v1.0.0).

const ID = "0123456789abcdef0123456789abcdef";
const comedy: DraftSource = { kind: "genre", key: "Comedy", label: "Comedy" };

function draft(change: Partial<ChannelDraft> = {}): ChannelDraft {
  return {
    name: "Funny Films",
    sources: [comedy],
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

function read(value: object): ChannelRules {
  const result = readRulesText(
    JSON.stringify({
      seed: "42",
      sources: [{ type: "genre", name: "Western" }],
      timing: { broadcastDay: { utcOffsetMinutes: 60, start: "06:00" } },
      ...value,
    }),
  );
  if (result.kind === "ok") return result.rules;
  if (result.kind === "unsupported" && result.rules) return result.rules;
  throw new Error(result.kind);
}

const NEW: RulesTarget = { kind: "new", carry: null };
const edit = (previous: ChannelRules): RulesTarget => ({
  kind: "edit",
  previous,
});
const from = (rules: ChannelRules) => draftFromRules(rules, (s) => s.key);
const text = (rules: ChannelRules) => writeRules(rules);

const kept = read({
  formatVersion: 1,
  name: "Western",
  sources: [
    { type: "genre", name: "Western", note: "mine" },
    { type: "yearRange", from: 1960, to: 1969 },
  ],
  maxRating: "PG",
  ordering: { mode: "randomInOrder" },
  timing: {
    blockLength: 3,
    broadcastDay: { utcOffsetMinutes: 60, start: "06:00" },
  },
  filler: { mode: "padToGrid", source: { type: "tag", name: "filler" } },
  note: "x",
});

describe("draftToRules", () => {
  it("writes a new shuffle with caps 3 and 1 at version 7", () => {
    const rules = draftToRules(draft({ name: "  Funny Films " }), 60, NEW);
    expect(rules.formatVersion).toBe(7);
    expect(rules.name).toBe("Funny Films");
    expect(rules.ordering?.mode).toBe("shuffle");
    expect(rules.ordering?.caps).toMatchObject({ series: 3, film: 1 });
    expect(rules.timing).toMatchObject({
      alignToGrid: false,
      epochHours: 24,
      blockLength: null,
      broadcastDay: { utcOffsetMinutes: 60, start: "06:00" },
    });
    expect(rules.filters).toBeNull();
    expect(rules.exclusions).toBeNull();
  });

  it("writes no caps for In order, and filters and left-out picks", () => {
    const rules = draftToRules(
      draft({
        order: "inOrder",
        filters: { ...draft().filters, only: "films" },
        leaveOut: [{ kind: "pick", key: ID, label: "A film" }],
      }),
      60,
      NEW,
    );
    expect(rules.ordering?.caps).toBeNull();
    expect(rules.filters?.kind).toBe("movie");
    expect(rules.exclusions).toMatchObject([{ kind: "item", id: ID }]);
  });

  it("keeps the lowest version of an edited old channel", () => {
    const old = read({ formatVersion: 1, ordering: { mode: "chronological" } });
    expect(text(draftToRules(from(old), 60, edit(old)))).toEqual(text(old));
  });

  it("carries what the builder cannot show through an edit", () => {
    const after = from(kept);
    expect(after.order).toBeNull();
    expect(text(draftToRules(after, 60, edit(kept)))).toEqual(text(kept));
  });

  it("drops the kept settings for the builder's own", () => {
    const rules = draftToRules({ ...from(kept), kept: [] }, 60, edit(kept));
    expect(rules.ordering?.mode).toBe("shuffle");
    expect(rules.sources).toMatchObject([{ kind: "genre", name: "Western" }]);
    expect(rules.sources).toHaveLength(1);
    expect(rules.timing.blockLength).toBeNull();
    expect(rules.filler).toBeNull();
    expect(rules.extras.size).toBe(0);
    expect(rules.formatVersion).toBe(2);
  });

  it("writes a copy as a new channel, keeping the carry", () => {
    const rules = draftToRules(from(kept), 60, { kind: "new", carry: kept });
    expect(rules.formatVersion).toBe(7);
    expect(rules.ordering?.mode).toBe("randomInOrder");
    expect(rules.sources).toHaveLength(2);
    expect(rules.sources[0].extras.get("note")).toBe("mine");
  });

  it("marks a channel adult from the stored channel only", () => {
    const fromDraft = draftToRules(draft({ adult: true }), 0, NEW);
    expect(isAdultMarked(fromDraft)).toBe(false);
    const copy = draftToRules(draft(), 0, {
      kind: "new",
      carry: null,
      adult: true,
    });
    expect(isAdultMarked(copy)).toBe(true);
    const edited = draftToRules(from(copy), 0, edit(copy));
    expect(isAdultMarked(edited)).toBe(true);
  });

  it("refuses kept settings without the rules they came from", () => {
    expect(() => draftToRules(from(kept), 60, NEW)).toThrow(RangeError);
  });

  it("writes rules at the format's limits that read back", () => {
    const many = Array.from({ length: 256 }, (_, i): DraftSource => ({
      kind: "tag",
      key: `T${i}`,
      label: "",
    }));
    const full = draft({ sources: many, leaveOut: many, filmCap: 10 });
    expect(draftProblem(full)).toBeNull();
    const rules = draftToRules(full, 60, NEW);
    const again = readRulesText(text(rules));
    expect(again.kind).toBe("ok");
  });

  const western = [{ type: "genre", name: "Western" }];

  it("keeps an uncapped shuffle until caps are chosen", () => {
    const plain = read({ formatVersion: 1 });
    expect(text(draftToRules(from(plain), 60, edit(plain)))).toEqual(
      text(plain),
    );
    const capped = { ...from(plain), seriesCap: 3, filmCap: 1 };
    const rules = draftToRules(capped, 60, edit(plain));
    expect(rules.formatVersion).toBe(2);
    expect(rules.ordering?.caps).toMatchObject({ series: 3, film: 1 });
  });

  it("keeps a day under 24 hours until caps are written", () => {
    const short = read({
      formatVersion: 1,
      timing: {
        epochHours: 12,
        broadcastDay: { utcOffsetMinutes: 60, start: "06:00" },
      },
    });
    const same = from(short);
    expect(draftToRules(same, 60, edit(short)).timing.epochHours).toBe(12);
    const capped = { ...same, seriesCap: 3, filmCap: 1 };
    expect(draftToRules(capped, 60, edit(short)).timing.epochHours).toBe(24);
  });

  it("makes room for real filters over a stale extra", () => {
    const old = read({ formatVersion: 1, filters: {} });
    expect(text(draftToRules(from(old), 60, edit(old)))).toEqual(text(old));
    const years = { ...from(old).filters, yearFrom: 1990, yearTo: 1999 };
    const rules = draftToRules({ ...from(old), filters: years }, 60, edit(old));
    expect(rules.formatVersion).toBe(2);
    expect(rules.filters?.yearFrom).toBe(1990);
    expect(rules.extras.has("filters")).toBe(false);
  });

  it("gives duplicate sources their own extras back", () => {
    const old = read({
      formatVersion: 2,
      sources: [
        { type: "genre", name: "Drama", future: 1 },
        { type: "tag", name: "x" },
        { type: "genre", name: "Drama", future: 2 },
      ],
      exclusions: [
        { type: "tag", name: "Skip", future: 3 },
        { type: "tag", name: "Skip", future: 4 },
      ],
    });
    const rules = draftToRules(from(old), 60, edit(old));
    expect(rules.sources).toEqual(old.sources);
    expect(rules.exclusions).toEqual(old.exclusions);
  });

  const studio = (formatVersion: number) =>
    read({
      formatVersion,
      sources: [{ type: "studio", name: "Studio A" }, ...western],
    });

  it("keeps the version of an edited studio or version 5 channel", () => {
    for (const version of [4, 5]) {
      const stored = studio(version);
      for (const gate of [false, true]) {
        const rules = draftToRules(from(stored), 60, edit(stored), gate);
        expect(text(rules)).toEqual(text(stored));
      }
    }
    const three = studio(3);
    expect(
      draftToRules(from(three), 60, edit(three), false).formatVersion,
    ).toBe(3);
    expect(draftToRules(from(three), 60, edit(three), true).formatVersion).toBe(
      4,
    );
  });

  it("copies a studio channel at version 7 with its studio in place", () => {
    const stored = studio(4);
    const rules = draftToRules(from(stored), 60, {
      kind: "new",
      carry: stored,
    });
    expect(rules.formatVersion).toBe(7);
    expect(rules.sources[0]).toMatchObject({
      kind: "studio",
      name: "Studio A",
    });
  });

  const curated = read({
    formatVersion: 3,
    sources: western,
    exclusions: [{ type: "studio", name: "Studio B" }],
    ordering: { mode: "curated", repeatGapMinutes: 240, pairUpToMinutes: 60 },
  });

  it("keeps the curated tunables and a left-out studio with their mode", () => {
    const rules = draftToRules(from(curated), 60, edit(curated));
    // A studio feature is written at 4 once that gate has passed.
    expect(text(rules)).toEqual(text({ ...curated, formatVersion: 4 }));
  });

  it("lowers a version 3 carry once nothing in it needs 3", () => {
    const own = draftToRules({ ...from(curated), order: "shuffle" }, 60, {
      kind: "edit",
      previous: curated,
    });
    expect(own.ordering).toMatchObject({
      mode: "shuffle",
      repeatGapMinutes: null,
      pairUpToMinutes: null,
    });
    const plain = read({
      formatVersion: 3,
      sources: western,
      ordering: { mode: "curated" },
    });
    const lowered = draftToRules(
      { ...from(plain), order: "shuffle" },
      60,
      edit(plain),
    );
    expect(lowered.formatVersion).toBe(2);
  });

  it("keeps a copied channel's adult mark", () => {
    const marked = draftToRules(draft(), 0, {
      kind: "new",
      carry: null,
      adult: true,
    });
    const copy = draftToRules(from(marked), 0, { kind: "new", carry: marked });
    expect(isAdultMarked(copy)).toBe(true);
  });

  it("reads a hyphenated, braced or upper-case ID as Fire does", () => {
    const key = "{01234567-89AB-CDEF-0123-456789ABCDEF}";
    const rules = draftToRules(
      draft({ sources: [{ kind: "show", key, label: "" }] }),
      0,
      NEW,
    );
    expect(rules.sources).toMatchObject([{ kind: "series", id: ID }]);
  });
});

// Fire's `fromRulesRoundTripsToRules`, over fifty drafts from a fixed seed.
function randomDraft(n: number): ChannelDraft {
  let state = BigInt(n);
  const below = (bound: number) => {
    state = splitmix64(state);
    return Number(BigInt.asUintN(64, state) % BigInt(bound));
  };
  const pick = <T>(values: readonly T[]) => values[below(values.length)]!;
  const pool: DraftSource[] = [
    { kind: "library", key: ID, label: "L" },
    { kind: "collection", key: ID, label: "C" },
    { kind: "tag", key: "late", label: "late" },
    comedy,
    { kind: "show", key: ID, label: "S" },
    { kind: "pick", key: ID, label: "P" },
  ];
  const some = (min: number, count: number) => {
    const left = [...pool];
    return Array.from(
      { length: min + below(count) },
      () => left.splice(below(left.length), 1)[0]!,
    );
  };
  const years = below(2) === 1;
  const from = 1950 + below(50);
  const minMinutes = below(2) === 1 ? 1 + below(99) : null;
  return draft({
    name: `Channel ${below(100)}`,
    sources: some(1, 3),
    leaveOut: some(0, 2),
    filters: {
      genres: ["Drama", "Crime"].slice(0, below(3)),
      yearFrom: years ? from : null,
      yearTo: years ? from + below(30) : null,
      minMinutes,
      maxMinutes: minMinutes === null ? null : minMinutes + below(100),
      only: pick([null, "films", "shows"] as const),
      maxRating: pick([null, "G", "PG"]),
    },
    order: pick(["shuffle", "rotation", "inOrder"] as const),
    seriesCap: 1 + below(10),
    filmCap: 1 + below(10),
    seed: BigInt(n),
  });
}

it("rules built from a draft of a channel's rules are the same rules", () => {
  for (let n = 0; n < 50; n += 1) {
    const built = draftToRules(randomDraft(n), 60, NEW);
    expect(text(draftToRules(from(built), 60, NEW))).toEqual(text(built));
  }
});
