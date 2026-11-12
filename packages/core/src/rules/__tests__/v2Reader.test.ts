// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId } from "../../model/types";
import {
  RawNumber,
  edit,
  libraryJson,
  minimalRules,
  readOk,
  source,
  textWithRaw,
  withField,
} from "../../testing/rulesSupport";
import { Src } from "../../testing/snapshots";
import { readRulesText, type RulesResult } from "../reader";
import {
  effectiveCaps,
  effectiveFilm,
  effectiveSeries,
  orderingMode,
} from "../types";
import { writeRules } from "../writer";

// Ported from V2ReaderTest.kt.

const ITEM_ID = "22222222222222222222222222222222";
const OTHER_ITEM_ID = "33333333333333333333333333333333";

type Tree = Record<string, unknown>;

function v2(): Tree {
  return withField(minimalRules(), "formatVersion", 2);
}

function withOrdering(fields: Tree = {}): Tree {
  return withField(v2(), "ordering", { mode: "rotation", ...fields });
}

function withCaps(series: unknown): Tree {
  return withOrdering({ caps: { series } });
}

function invalid(root: Tree): Extract<RulesResult, { kind: "invalid" }> {
  const result = readRulesText(textWithRaw(root));
  if (result.kind !== "invalid") {
    throw new Error(`expected Invalid, got ${JSON.stringify(result)}`);
  }
  return result;
}

function filtersOf(fields: Tree): Tree {
  return withField(v2(), "filters", fields);
}

describe("V2Reader", () => {
  it("aVersion2FileWithEveryFeatureReadsOk", () => {
    let root = withField(v2(), "sources", [
      libraryJson(),
      source("item", { id: ITEM_ID }),
    ]);
    root = withField(root, "exclusions", [
      source("item", { id: OTHER_ITEM_ID }),
    ]);
    root = withField(root, "ordering", {
      mode: "rotation",
      caps: { series: 4, film: 2 },
    });
    root = withField(root, "filters", {
      genres: ["Comedy", "Drama"],
      years: { from: 1990, to: 1999 },
      runtime: { minMinutes: 10, maxMinutes: 40 },
      kind: "episode",
    });
    root = edit(root, "timing", (it) => withField(it, "epochHours", 24));
    const rules = readOk(textWithRaw(root));
    expect(rules.formatVersion).toBe(2);
    expect(rules.sources[1]).toEqual(Src.item(canonicalId(ITEM_ID)));
    expect(rules.exclusions).toEqual([Src.item(canonicalId(OTHER_ITEM_ID))]);
    expect(orderingMode(rules)).toBe("rotation");
    expect(rules.ordering?.caps?.series).toBe(4);
    expect(rules.ordering?.caps?.film).toBe(2);
    const filters = rules.filters;
    expect(filters?.genres).toEqual(["Comedy", "Drama"]);
    expect(filters?.yearFrom).toBe(1990);
    expect(filters?.yearTo).toBe(1999);
    expect(filters?.minRuntimeMinutes).toBe(10);
    expect(filters?.maxRuntimeMinutes).toBe(40);
    expect(filters?.kind).toBe("episode");
    expect(JSON.parse(writeRules(rules))).toEqual(root);
  });

  it("inOrderAndACappedShuffleRead", () => {
    const inOrder = withField(v2(), "ordering", { mode: "inOrder" });
    expect(orderingMode(readOk(textWithRaw(inOrder)))).toBe("inOrder");
    const shuffle = withField(v2(), "ordering", { mode: "shuffle", caps: {} });
    const caps = effectiveCaps(readOk(textWithRaw(shuffle)));
    expect(caps === null ? null : effectiveSeries(caps)).toBe(3);
  });

  it("capsDefaultWhenPartsAreMissing", () => {
    const rules = readOk(textWithRaw(withOrdering({ caps: {} })));
    const caps = rules.ordering?.caps;
    expect(
      caps === null || caps === undefined ? null : effectiveSeries(caps),
    ).toBe(3);
    expect(
      caps === null || caps === undefined ? null : effectiveFilm(caps),
    ).toBe(1);
    expect(caps?.series).toBeNull();
  });

  it("capsOutOfRangeAreInvalid", () => {
    const bad: unknown[] = [0, 11, "3", new RawNumber("3.0"), null];
    for (const value of bad) {
      const label =
        value instanceof RawNumber ? value.text : JSON.stringify(value);
      const result = invalid(withCaps(value));
      expect([label, result.reason.includes("ordering.caps.series")]).toEqual([
        label,
        true,
      ]);
      expect([label, result.reason.includes("3.0")]).toEqual([label, false]);
    }
    const film = withOrdering({ caps: { film: 11 } });
    expect(invalid(film).reason.includes("ordering.caps.film")).toBe(true);
    expect(readRulesText(textWithRaw(withOrdering({ caps: 3 }))).kind).toBe(
      "invalid",
    );
  });

  it("capsAreValidatedWhateverTheMode", () => {
    const root = withField(v2(), "ordering", {
      mode: "chronological",
      caps: { series: 0 },
    });
    expect(invalid(root).reason.includes("ordering.caps.series")).toBe(true);
  });

  it("capsWithEpochHours12AreInvalid", () => {
    const root = edit(withOrdering({ caps: {} }), "timing", (it) =>
      withField(it, "epochHours", 12),
    );
    expect(invalid(root).reason).toBe("Caps need a 24-hour epoch");
    const bare = withField(v2(), "ordering", { mode: "rotation" });
    invalid(edit(bare, "timing", (it) => withField(it, "epochHours", 12)));
  });

  it("filtersWrongTypesAreInvalid", () => {
    const year = (from: number, to: number) => ({ from, to });
    const cases: Tree[] = [
      filtersOf({ genres: "Comedy" }),
      filtersOf({ genres: [] }),
      filtersOf({ genres: [1] }),
      filtersOf({ genres: [""] }),
      filtersOf({ years: year(0, 5) }),
      filtersOf({ years: year(2000, 1999) }),
      filtersOf({ years: { from: 2000 } }),
      filtersOf({ runtime: { minMinutes: 0 } }),
      filtersOf({ runtime: { maxMinutes: 1441 } }),
      filtersOf({ runtime: {} }),
      filtersOf({ runtime: { minMinutes: 30, maxMinutes: 20 } }),
      filtersOf({ kind: 7 }),
      withField(v2(), "filters", "x"),
    ];
    cases.forEach((root, i) => {
      const result = invalid(root);
      expect([
        `case ${i}: ${result.reason}`,
        result.reason.includes("filters"),
      ]).toEqual([`case ${i}: ${result.reason}`, true]);
    });
  });

  it("anUnknownFilterKindIsUnsupported", () => {
    const result = readRulesText(textWithRaw(filtersOf({ kind: "season" })));
    expect(result.kind).toBe("unsupported");
    if (result.kind === "unsupported") {
      expect(result.reason.includes("season")).toBe(true);
    }
  });

  it("anItemSourceNeedsACanonicalId", () => {
    invalid(withField(v2(), "sources", [source("item")]));
    invalid(withField(v2(), "sources", [source("item", { id: "ABC" })]));
    invalid(withField(v2(), "sources", [source("item", { id: 7 })]));
  });

  it("anItemCannotBeFiller", () => {
    const item = source("item", { id: ITEM_ID });
    const filler = { mode: "padToGrid", source: item };
    invalid(withField(v2(), "filler", filler));
  });

  it("anEmptyFiltersObjectReadsAndWritesBack", () => {
    const rules = readOk(textWithRaw(filtersOf({})));
    expect(rules.filters).not.toBeNull();
    expect(rules.filters?.genres).toBeNull();
    const written = writeRules(rules);
    expect(written.includes('"filters": {}')).toBe(true);
    expect(readOk(written)).toEqual(rules);
  });

  it("aVersion2FileWritesFieldsInTheDocumentedOrder", () => {
    let root = withField(v2(), "ordering", {
      mode: "shuffle",
      caps: { film: 2, series: 4 },
    });
    root = withField(root, "filters", {
      kind: "movie",
      runtime: { maxMinutes: 90, minMinutes: 5 },
      years: { to: 2000, from: 1990 },
      genres: ["Comedy"],
    });
    const rules = readOk(textWithRaw(root));
    const written = writeRules(rules);
    const names = [
      "formatVersion",
      "seed",
      "sources",
      "ordering",
      "caps",
      "series",
      "film",
      "filters",
      "genres",
      "years",
      "from",
      "to",
      "runtime",
      "minMinutes",
      "maxMinutes",
      "kind",
      "timing",
    ];
    const positions = names.map((it) => written.indexOf(`"${it}"`));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions.some((it) => it < 0)).toBe(false);
    expect(readOk(written)).toEqual(rules);
  });

  it("anUnknownFilterKindDoesNotHideAnInvalidPart", () => {
    const bad = filtersOf({ kind: "season", genres: [] });
    expect(invalid(bad).reason.includes("filters.genres")).toBe(true);
    const years = { from: 2000, to: 1999 };
    invalid(filtersOf({ kind: "season", years }));
  });

  it("unknownFieldsInsideFiltersAreKeptAndWrittenBack", () => {
    const root = filtersOf({
      genres: ["Comedy"],
      years: { from: 1990, to: 1999, yearsNew: 1 },
      runtime: { minMinutes: 5, runtimeNew: [true] },
      kind: "movie",
      filtersNew: { deep: "x" },
    });
    const rules = readOk(textWithRaw(root));
    expect(new Set(rules.filters?.extras.keys())).toEqual(
      new Set(["filtersNew"]),
    );
    expect(new Set(rules.filters?.yearsExtras.keys())).toEqual(
      new Set(["yearsNew"]),
    );
    expect(new Set(rules.filters?.runtimeExtras.keys())).toEqual(
      new Set(["runtimeNew"]),
    );
    expect(JSON.parse(writeRules(rules))).toEqual(root);
  });
});
