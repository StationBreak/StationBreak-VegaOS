// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { RATING_TIERS, RATINGS } from "../../rules/vocabulary";
import { ratingRank } from "../../rules/rating";
import { countryLevel, countryPrefix } from "../countryRatingTables";
import { RATING_LEVELS, ratingLevelOf } from "../ratingMap";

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

  // Pins the parse order (#1006): a system prefix is tried before a `/` list. No country table has a `TV` or `PG` code, so
  // these fall through to the list. FUTURE HAZARD: a PG or TV country table would cut `PG-13/R` and `TV-14/TV-MA` at the
  // first `-` and misread them, so whoever adds one must see this fail and fix the order first.
  it("aListLikeUsNamesIsReadAsAListNotAsACountryPrefix", () => {
    expect(countryLevel("PG-13/R")).toBeNull();
    expect(countryLevel("TV-14/TV-MA")).toBeNull();
    expect(ratingLevelOf("PG-13/R")).toBe(5);
    expect(ratingLevelOf("TV-14/TV-MA")).toBe(6);
  });

  // kid-hold-10 (#987): AU PG is 10 (the override). A space is not a country separator, so `AU PG` stays unknown.
  it("auPgIsTenWithACountrySeparator", () => {
    expect(ratingLevelOf("AU PG")).toBeNull();
    expect(ratingLevelOf("AU-PG")).toBe(2);
    expect(ratingLevelOf("AU:PG")).toBe(2);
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
  // the wrong place after an astral character (one code point, two code units).
  it("aCountryPrefixIsCutByCodeUnitSoAnAstralCharacterDoesNotMoveIt", () => {
    expect(countryPrefix("DE-12")).toEqual(["DE", "12"]);
    expect(countryPrefix("DE:12")).toEqual(["DE", "12"]);
    expect(countryPrefix("DE/12")).toEqual(["DE", "12"]);
    // An astral character before the separator is not a code, and moves nothing after it.
    expect(countryPrefix("\u{1F600}-12")).toBeNull();
    expect(ratingLevelOf("\u{1F600}-12")).toBeNull();
    expect(ratingLevelOf("DE-\u{1F600}")).toBeNull();
    // A separator first, no separator, an unknown country or rating: unknown.
    expect(countryPrefix("-12")).toBeNull();
    expect(countryPrefix("DE12")).toBeNull();
    expect(countryPrefix("DE-")).toBeNull();
    expect(ratingLevelOf("DE12")).toBeNull();
    expect(ratingLevelOf("XX-12")).toBeNull();
    expect(ratingLevelOf("DE-99")).toBeNull();
  });

  // #245: the cut and the lookup never throw and never read an inherited property, whatever the text.
  it("aCountryKeyThatIsNotInTheTableIsUnknownAndNeverThrows", () => {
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
      "DE-constructor",
      "FSK-toString",
      "DE-" + "1".repeat(100_000),
      "D".repeat(100_000) + "-12",
    ];
    for (const key of keys) {
      const shown = key.slice(0, 12);
      expect({ key: shown, level: ratingLevelOf(key) }).toEqual({
        key: shown,
        level: null,
      });
    }
  });
});
