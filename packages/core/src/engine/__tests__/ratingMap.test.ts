// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { RATING_TIERS, RATINGS } from "../../rules/vocabulary";
import { ratingRank } from "../../rules/rating";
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
});
