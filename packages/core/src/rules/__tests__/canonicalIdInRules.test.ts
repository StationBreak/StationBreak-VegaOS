// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  PLACEHOLDER_ID,
  libraryJson,
  minimalRules,
  source,
  textOf,
  withField,
} from "../../testing/rulesSupport";
import { readRulesText } from "../reader";

// Ported from CanonicalIdInRulesTest.kt.

const badIds = [
  "11111111-1111-1111-1111-111111111111",
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  "{11111111111111111111111111111111}",
  "1111111111111111111111111111111",
  "111111111111111111111111111111111",
  "gggggggggggggggggggggggggggggggg",
  "",
];

function idPlaces(id: string): [string, Record<string, unknown>][] {
  const bad = (type: string) => source(type, { id });
  const filler = { mode: "none", source: bad("collection") };
  return [
    ["sources[0].id", withField(minimalRules(), "sources", [bad("library")])],
    [
      "sources[1].id",
      withField(minimalRules(), "sources", [libraryJson(), bad("collection")]),
    ],
    [
      "sources[0].id (series)",
      withField(minimalRules(), "sources", [bad("series")]),
    ],
    [
      "exclusions[0].id",
      withField(minimalRules(), "exclusions", [bad("library")]),
    ],
    [
      "exclusions[0].id (series)",
      withField(minimalRules(), "exclusions", [bad("series")]),
    ],
    ["filler.source.id", withField(minimalRules(), "filler", filler)],
  ];
}

describe("CanonicalIdInRules", () => {
  it("rejectsABadIdInEveryPlaceAnIdCanAppearAndNamesTheField", () => {
    for (const id of badIds) {
      for (const [place, rules] of idPlaces(id)) {
        const result = readRulesText(textOf(rules));
        expect([`'${id}' in ${place} was accepted`, result.kind]).toEqual([
          `'${id}' in ${place} was accepted`,
          "invalid",
        ]);
        if (result.kind !== "invalid") continue;
        const field = place.split(" ")[0];
        expect([
          `${place}: ${result.reason}`,
          result.reason.includes(field),
        ]).toEqual([`${place}: ${result.reason}`, true]);
        // The reason does not echo the ID.
        expect(id.length > 0 && result.reason.includes(id)).toBe(false);
      }
    }
  });

  it("rejectsAnIdThatIsNotAString", () => {
    const rules = withField(minimalRules(), "sources", [
      source("library", { id: 11111 }),
    ]);
    expect(readRulesText(textOf(rules)).kind).toBe("invalid");
  });

  it("theReaderDoesNotRepairAnId", () => {
    const result = readRulesText(
      ExampleFiles.invalid.get("uppercase-id.json") as string,
    );
    expect(result.kind).toBe("invalid");
  });

  it("acceptsACanonicalIdInEveryPlace", () => {
    for (const [place, rules] of idPlaces(PLACEHOLDER_ID)) {
      expect([place, readRulesText(textOf(rules)).kind]).toEqual([place, "ok"]);
    }
  });
});
