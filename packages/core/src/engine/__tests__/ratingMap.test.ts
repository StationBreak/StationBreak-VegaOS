// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { RATING_TIERS, RATINGS } from "../../rules/vocabulary";
import { ratingRank } from "../../rules/rating";
import { RATING_LEVELS, countryLevelIn, ratingLevelOf } from "../ratingMap";

// Ported from RatingMapTest.kt: the US-first rating map (ADR-0028, #987). The full table of cases is in
// `kid-hold-6.json` (kidHold6Vectors.test.ts).
describe("RatingMap", () => {
  // TV and PG are also ISO country codes (Tuvalu, Papua New Guinea): the US names are read first, whole.
  it("tv14IsNeverReadAsACountryCode", () => {
    expect(ratingLevelOf("TV-14")).toBe(4);
    expect(ratingLevelOf("tv-14-v")).toBe(4);
    expect(ratingLevelOf("TV-14/TV-MA")).toBe(6);
    expect(ratingLevelOf("PG-13")).toBe(3);
  });

  // #987 maps AU PG to 10 once a licensed Australian table lands. Until then it is unknown, so adult.
  it("auPgIsUnknownUntilALicensedTableLands", () => {
    expect(ratingLevelOf("AU PG")).toBeNull();
    expect(ratingLevelOf("AU-PG")).toBeNull();
    expect(ratingLevelOf("AU:PG")).toBeNull();
  });

  it("aUsLadderNameMapsToItsRulesLadderRankExceptApproved", () => {
    for (const name of [...RATINGS].filter((n) => n !== "Approved")) {
      expect({ name, level: ratingLevelOf(name) }).toEqual({
        name,
        level: ratingRank(name),
      });
    }
    expect(ratingLevelOf("Approved")).toBeNull();
    expect(RATING_TIERS.length).toBe(RATING_LEVELS.length);
  });

  // #215: the cut at the separator is a code-unit index, because the slices are by code unit. A code point count put it in
  // the wrong place after an astral character (one code point, two code units), which matters once a country table lands.
  it("aCountryPrefixIsCutByCodeUnitSoAnAstralCharacterDoesNotMoveIt", () => {
    const tables = new Map([
      ["DE", new Map([["12", 3]])],
      // A code that is one astral character (two code units), as a table keyed by a name or flag might have.
      ["\u{1F1E9}", new Map([["12", 4]])],
      ["A\u{1F600}B", new Map([["16", 5]])],
    ]);
    expect(countryLevelIn("DE-12", tables)).toBe(3);
    expect(countryLevelIn("DE:12", tables)).toBe(3);
    expect(countryLevelIn("DE/12", tables)).toBe(3);
    expect(countryLevelIn("\u{1F1E9}-12", tables)).toBe(4);
    expect(countryLevelIn("A\u{1F600}B-16", tables)).toBe(5);
    // A separator first, no separator, an unknown country or rating: unknown.
    expect(countryLevelIn("-12", tables)).toBeNull();
    expect(countryLevelIn("DE12", tables)).toBeNull();
    expect(countryLevelIn("XX-12", tables)).toBeNull();
    expect(countryLevelIn("DE-99", tables)).toBeNull();
    // The empty shipped table maps nothing.
    expect(ratingLevelOf("DE-12")).toBeNull();
  });

  // #245: the cut and the lookup never throw and never read an inherited property, whatever the text. The tables here are
  // tests' own; a shipped table is checked to hold levels 0..RATING_LEVELS.length-1 when one lands (#987).
  it("aCountryKeyThatIsNotInTheTableIsUnknownAndNeverThrows", () => {
    const tables = new Map([["DE", new Map([["12", 3]])]]);
    const keys = [
      "",
      "   ",
      "DE-",
      "DE- ",
      "\ud800-12",
      "DE-\ud800",
      "__proto__-12",
      "constructor-12",
      "toString-12",
      "DE-__proto__",
      "de-12",
      "DE-" + "1".repeat(100_000),
      "D".repeat(100_000) + "-12",
    ];
    for (const key of keys) {
      const shown = key.slice(0, 12);
      expect({ key: shown, level: countryLevelIn(key, tables) }).toEqual({
        key: shown,
        level: null,
      });
    }
    // A table keyed like an object prototype is only found by its own key.
    const own = new Map([["__proto__", new Map([["12", 2]])]]);
    expect(countryLevelIn("__proto__-12", own)).toBe(2);
    expect(countryLevelIn("constructor-12", own)).toBeNull();
    expect(countryLevelIn("DE-12", new Map())).toBeNull();
  });
});
