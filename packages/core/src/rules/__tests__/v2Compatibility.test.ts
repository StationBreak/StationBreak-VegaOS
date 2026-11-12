// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  PLACEHOLDER_ID,
  copyRules,
  edit,
  libraryJson,
  minimalRules,
  readOk,
  rulesOf,
  source,
  textWithRaw,
  withField,
} from "../../testing/rulesSupport";
import { filtersOf } from "../../testing/snapshots";
import { readRulesText } from "../reader";
import {
  effectiveBlockLength,
  effectiveCaps,
  normalised,
  orderingMode,
  requiredVersion,
  withVersion,
} from "../types";
import { writeRules } from "../writer";

// Ported from V2CompatibilityTest.kt. A version 2 reader reads a version 1 file as a version 1 reader does
// (docs/rules-format.md, "Format version").

function mode(name: string): Record<string, unknown> {
  return { mode: name };
}

describe("V2Compatibility", () => {
  it("everyV1ExampleStillReadsAndWritesIdentically", () => {
    for (const [name, text] of ExampleFiles.valid) {
      const rules = rulesOf(readRulesText(text));
      expect([name, rules?.formatVersion]).toEqual([name, 1]);
      expect([name, writeRules(rules as NonNullable<typeof rules>)]).toEqual([
        name,
        text,
      ]);
    }
  });

  it("aVersion1FileUsingRotationIsUnsupported", () => {
    for (const name of ["rotation", "inOrder"]) {
      const result = readRulesText(
        textWithRaw(withField(minimalRules(), "ordering", mode(name))),
      );
      expect([name, result.kind]).toEqual([name, "unsupported"]);
      if (result.kind === "unsupported") {
        expect(result.reason).toBe(
          `ordering mode '${name}' is not known to this version`,
        );
        expect(result.rules).toBeNull();
      }
    }
  });

  it("aVersion1FileUsingAnItemSourceIsUnsupported", () => {
    const item = source("item", { id: PLACEHOLDER_ID });
    const asSource = withField(minimalRules(), "sources", [
      libraryJson(),
      item,
    ]);
    expect(readRulesText(textWithRaw(asSource)).kind).toBe("unsupported");
    expect(
      readRulesText(
        textWithRaw(withField(minimalRules(), "exclusions", [item])),
      ).kind,
    ).toBe("unsupported");
  });

  it("aVersion1FileWithAFiltersFieldKeepsItAsAnExtra", () => {
    const filters = { kind: "season", genres: "nope" };
    const text = textWithRaw(withField(minimalRules(), "filters", filters));
    const rules = readOk(text);
    expect(rules.extras.get("filters")).toEqual(
      new Map([
        ["kind", "season"],
        ["genres", "nope"],
      ]),
    );
    expect(rules.filters).toBeNull();
    expect(writeRules(readOk(writeRules(rules)))).toBe(writeRules(rules));
    expect(writeRules(rules).includes('"filters"')).toBe(true);
  });

  it("aVersion1FileWithCapsInOrderingKeepsThemAsExtras", () => {
    const caps = { series: 99 };
    const ordering = { mode: "shuffle", caps };
    const rules = readOk(
      textWithRaw(withField(minimalRules(), "ordering", ordering)),
    );
    expect(rules.ordering?.extras.get("caps")).toEqual(
      new Map([["series", { kind: "number", text: "99" }]]),
    );
    expect(rules.ordering?.caps).toBeNull();
    expect(effectiveCaps(rules)).toBeNull();
    const short = withField(minimalRules(), "ordering", ordering);
    readOk(
      textWithRaw(
        edit(short, "timing", (it) => withField(it, "epochHours", 12)),
      ),
    );
  });

  it("aVersion1FileWithBlockLengthAndShuffleIsUnchanged", () => {
    const text = textWithRaw(
      edit(
        withField(minimalRules(), "ordering", mode("shuffle")),
        "timing",
        (it) => withField(it, "blockLength", 3),
      ),
    );
    const rules = readOk(text);
    expect(orderingMode(rules)).toBe("shuffle");
    expect(effectiveBlockLength(rules.timing)).toBe(3);
    expect(requiredVersion(rules)).toBe(1);
    expect(rules.formatVersion).toBe(1);
  });

  it("normalisedWritesTheLowestVersionTheFeaturesNeed", () => {
    const plain = readOk(
      textWithRaw(withField(minimalRules(), "formatVersion", 2)),
    );
    expect(normalised(plain).formatVersion).toBe(1);
    const filtered = readOk(
      textWithRaw(
        withField(withField(minimalRules(), "formatVersion", 2), "filters", {}),
      ),
    );
    expect(normalised(filtered).formatVersion).toBe(2);
    expect(normalised(filtered)).toEqual(filtered);
  });

  it("aV1CopyWithAFiltersExtraUpgradesCleanly", () => {
    const old = readOk(
      textWithRaw(withField(minimalRules(), "filters", { kind: "season" })),
    );
    const upgraded = copyRules(withVersion(old, 2), {
      filters: filtersOf({ kind: "movie" }),
    });
    const reread = readOk(writeRules(upgraded));
    expect(reread.formatVersion).toBe(2);
    expect(reread.filters?.kind).toBe("movie");
    expect(reread.extras.get("filters")).toBeUndefined();
  });
});
