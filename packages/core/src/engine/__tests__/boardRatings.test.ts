// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ANDROID_TV_SYSTEMS } from "../androidTvRatingSystems";
import { BOARD_PREFIXES, FSK } from "../boardRatings";
import { idOf, movie } from "../../testing/snapshots";
import { ratingLevelOf } from "../ratingMap";
import { ratingTierOf } from "../ratingTier";

// Ported from BoardRatingsTest.kt: the safety rules of the board ratings and the prefix rule of `kid-hold-13` (#987);
// `kid-hold-13.json` pins them.
const kidsMovie = (rating: string) =>
  movie(idOf(1), { rating, genres: ["Kids"] });

describe("BoardRatings", () => {
  it("everyCountryOfTheXmlHasANameToPrefixIt", () => {
    const named = new Set(BOARD_PREFIXES.values());
    for (const system of ANDROID_TV_SYSTEMS) {
      for (const code of system.countries) expect(named.has(code)).toBe(true);
    }
  });

  it("aCountryNamePrefixReadsAsItsCode", () => {
    for (const [name, code] of BOARD_PREFIXES) {
      if (code === FSK || code === "US") continue;
      for (const separator of ["-", ":", "/", " : "]) {
        const spelling = `${name}${separator}12`;
        expect({ spelling, level: ratingLevelOf(spelling) }).toEqual({
          spelling,
          level: ratingLevelOf(`${code}-12`),
        });
      }
    }
  });

  it("aBareAllAgesWordIsFamilyAtMostAndNeverKids", () => {
    for (const word of [
      "U",
      "ALL",
      "GA",
      "ATP",
      "UNIVERSAL",
      "u",
      "all",
      "Rated U",
    ]) {
      expect(ratingLevelOf(word)).toBe(2);
      expect(ratingTierOf(kidsMovie(word), null)).toBe("family");
    }
    // With a system in them they keep their level.
    for (const rating of ["GB-U", "UK:U", "KR-ALL", "BR-GA", "AR-ATP"]) {
      expect(ratingLevelOf(rating)).toBe(0);
      expect(ratingTierOf(kidsMovie(rating), null)).toBe("kids");
    }
  });

  it("fskReadsItsFiveOfficialValuesOnly", () => {
    expect(
      ["0", "6", "12", "16", "18"].map((a) => ratingLevelOf(`FSK-${a}`)),
    ).toEqual([0, 1, 3, 5, 6]);
    for (const rating of [
      "FSK-7",
      "FSK-9",
      "FSK-5",
      "FSK",
      "FSK-",
      "ab",
      "ab 7",
      "DE:FSK 7",
      "FSK-12PG",
    ]) {
      expect({ rating, level: ratingLevelOf(rating) }).toEqual({
        rating,
        level: null,
      });
    }
  });

  it("theTinyMediaManagerGermanSpellingsAllReadSixteen", () => {
    for (const rating of [
      "DE:FSK 16",
      "DE:FSK16",
      "DE:16",
      "DE:ab 16",
      "Germany:FSK 16",
      "FSK 16",
      "fsk16",
    ]) {
      expect(ratingLevelOf(rating)).toBe(5);
      expect(ratingTierOf(movie(idOf(1), { rating }), null)).toBe("adult");
    }
  });

  it("aBoardRatingRoundsUpNeverDown", () => {
    const expected: Record<string, number> = {
      "12A": 3,
      "GB-12": 3,
      "FSK 12": 3,
      PG12: 3,
      "AU-M": 5,
      "GB-15": 5,
      "MA15+": 5,
      "AU-PG": 2,
    };
    for (const [rating, level] of Object.entries(expected)) {
      expect({ rating, level: ratingLevelOf(rating) }).toEqual({
        rating,
        level,
      });
    }
  });

  it("theUsPrefixReadsTheUsLadderAndTv14IsNeverTuvalu", () => {
    expect(ratingLevelOf("US:PG")).toBe(ratingLevelOf("PG"));
    expect(ratingLevelOf("US-R")).toBe(ratingLevelOf("R"));
    expect(ratingLevelOf("TV-14")).toBe(4);
    expect(ratingLevelOf("US:TV-14")).toBe(4);
    expect(ratingLevelOf("US:")).toBeNull();
    expect(ratingLevelOf("US-12PG")).toBeNull();
  });

  it("anUnknownBoardRatingStaysAdult", () => {
    for (const rating of [
      "GB-12PG",
      "JP-PG15",
      "AU-MA16+",
      "UK:",
      "UK",
      "United Kingdom:",
      "Germany:Zero",
    ]) {
      expect(ratingLevelOf(rating)).toBeNull();
      expect(ratingTierOf(kidsMovie(rating), null)).toBe("adult");
    }
  });
});
