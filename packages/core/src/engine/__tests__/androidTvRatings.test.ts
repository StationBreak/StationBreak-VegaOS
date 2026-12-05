// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ANDROID_TV_SYSTEMS } from "../androidTvRatingSystems";
import { RATING_TIERS } from "../../rules/vocabulary";
import {
  LIB,
  Src,
  idOf,
  movie,
  rules,
  snapshot,
} from "../../testing/snapshots";
import { CEILING_CHOICES, passesKidCeiling } from "../kidHold";
import { evaluatePool } from "../poolEvaluator";
import { POOL_CUSTOM, POOL_GROWN_UP } from "../poolPolicy";
import { admits, ratingTierOf } from "../ratingTier";
import { ratingRank } from "../../rules/rating";
import { isExplicit, ratingLevelOf } from "../ratingMap";

// Ported from AndroidTvRatingsTest.kt: the safety rules of the non-US ratings of `kid-hold-10` (#987). The Android TV
// ratings XML's systems map only at or above their age hint, unknown and unrated stay adult, and a bare age is never kids.
// The full table is pinned by `kid-hold-10.json`.

// The ladder rung of an age, from the ladder of #987 (ALL is all ages, 7 is 1 to 7, 10 is 8 to 10, 13 is 11 to 13, 14,
// 16 is 15 to 16, 18 is 17 and up: kid-hold-14, #1006). Written here on its own, not with the rating map's code.
function rungOf(age: number): number {
  if (age <= 0) return 0;
  if (age <= 7) return 1;
  if (age <= 10) return 2;
  if (age <= 13) return 3;
  if (age === 14) return 4;
  if (age <= 16) return 5;
  return 6;
}

// The StationBreak decisions on top of the XML (the overrides of `countryRatingTables.ts`): the AU PG override is the one
// rating below its hint (owner decision, #987); the others fail up from a hint the rating's own name contradicts, and the
// adult-only labels AU R, SG R21 and TH 19 are Explicit (#1124, #1128). KR 19 and JP 19 and 20 are Adult (#987).
const OVERRIDES: ReadonlyMap<string, number | null> = new Map([
  ["AU-PG", 2],
  ["AU-R", 7],
  ["SG-R21", 7],
  ["TH-19", 7],
  ["NZ-PGR", 2],
  ["NZ-AO", 7],
  ["SG-PG", 2],
  ["ES-X", 7],
  ["ES-X-RATED", 7],
  ["CA-E", null],
  ["CA-EXEMPT", null],
]);

function eachRating(check: (key: string, ageHint: number) => void): void {
  let count = 0;
  for (const system of ANDROID_TV_SYSTEMS) {
    for (const country of system.countries) {
      for (const rating of system.ratings) {
        for (const name of rating.names) {
          count++;
          check(`${country}-${name}`, rating.ageHint);
        }
      }
    }
  }
  expect(count).toBeGreaterThan(500);
}

const kidsMovie = (rating: string | null, id = 1) =>
  movie(idOf(id), { rating, genres: ["Kids"] });

describe("AndroidTvRatings", () => {
  it("everyRatingMapsAtOrAboveItsAgeHint", () => {
    eachRating((key, hint) => {
      const expected = OVERRIDES.has(key)
        ? (OVERRIDES.get(key) ?? null)
        : rungOf(hint);
      expect({ key, hint, level: ratingLevelOf(key) }).toEqual({
        key,
        hint,
        level: expected,
      });
    });
  });

  it("everyCountryPrefixSpellingReadsTheSame", () => {
    eachRating((key) => {
      const level = ratingLevelOf(key);
      const country = key.slice(0, key.indexOf("-"));
      const name = key.slice(key.indexOf("-") + 1);
      for (const spelling of [
        `${country}:${name}`,
        `${country}: ${name}`,
        `${country}/${name}`,
        key.toLowerCase(),
      ]) {
        expect({ spelling, level: ratingLevelOf(spelling) }).toEqual({
          spelling,
          level,
        });
      }
    });
  });

  it("nothingTheTableMapsBelow18IsExplicit", () => {
    eachRating((key) => {
      const level = ratingLevelOf(key);
      if (level !== null && level < 6) expect(isExplicit(key)).toBe(false);
      if (level === 7) expect(isExplicit(key)).toBe(true);
    });
  });

  // A kid channel admits a rating only at level ALL or 7: never one whose age hint is above 7 (AU PG is 10).
  it("aKidChannelNeverAdmitsARatingAboveItsKidsLimit", () => {
    eachRating((key, hint) => {
      const film = kidsMovie(key);
      const aboveKids = hint > 7 || key === "AU-PG";
      if (aboveKids)
        expect({ key, admitted: admits(film, null) }).toEqual({
          key,
          admitted: false,
        });
      for (const ceiling of [null, ...CEILING_CHOICES]) {
        if (passesKidCeiling(film, null, ceiling))
          expect(aboveKids).toBe(false);
      }
    });
  });

  // #1124: a custom or grown-up channel's ceiling reads the mapped level, never above it, and under Custom (no hold beyond the
  // young-ceiling tier limit) exactly at or below it.
  it("aCeilingPassesARatingExactlyWhenItsMappedLevelIsWithinIt", () => {
    const ceilings = RATING_TIERS.flat().filter((name) => name !== "Approved");
    eachRating((key) => {
      const level = ratingLevelOf(key); // null for Exempt: it fails every ceiling
      const library = snapshot({ items: [movie(idOf(1), { rating: key })] });
      for (const ceiling of ceilings) {
        const channel = rules([Src.library(LIB)], { maxRating: ceiling });
        const within =
          level !== null && level <= (ratingRank(ceiling) as number);
        for (const policy of [POOL_CUSTOM, POOL_GROWN_UP]) {
          const passes =
            evaluatePool(channel, library, policy).items.length > 0;
          // Grown-up also drops Explicit and holds a young ceiling to its tiers, so it may only air less.
          if (passes)
            expect({ key, ceiling, policy: policy.kind, within }).toEqual({
              key,
              ceiling,
              policy: policy.kind,
              within: true,
            });
        }
        const custom =
          evaluatePool(channel, library, POOL_CUSTOM).items.length > 0;
        // Under Custom a young ceiling also holds the tier limit, which only removes (a vetoed or gory title); a bare rating has no veto.
        expect({ key, ceiling, custom }).toEqual({
          key,
          ceiling,
          custom: within,
        });
      }
    });
  });

  it("theAdultOnlyLabelsAreExplicit", () => {
    for (const rating of ["AU-R", "SG-R21", "TH-19"]) {
      expect(ratingLevelOf(rating)).toBe(7);
      expect(isExplicit(rating)).toBe(true);
      expect(ratingTierOf(movie(idOf(1), { rating }), null)).toBe("explicit");
    }
    // Not the US R, nor the labels one rung below.
    for (const rating of ["R", "AU-M", "SG-M18", "KR-15", "JP-18"]) {
      expect(isExplicit(rating)).toBe(false);
    }
  });

  // #987: KR 19 and JP 19 and 20 are mainstream adult ratings: Adult (level 6), not Explicit.
  it("theMainstreamAdultLabelsAreAdultNotExplicit", () => {
    for (const rating of ["KR-19", "JP-19", "JP-20", "JP-19+", "KR 19"]) {
      expect(isExplicit(rating)).toBe(false);
    }
    for (const rating of ["KR-19", "JP-19", "JP-20", "JP-19+", "KR 19"]) {
      expect(ratingTierOf(movie(idOf(1), { rating }), null)).toBe("adult");
    }
    expect(ratingLevelOf("KR-19")).toBe(6);
    expect(ratingLevelOf("JP-20")).toBe(6);
    expect(isExplicit("KR-Restricted Screening")).toBe(true);
  });

  // #1128: the same labels with a space after the country code are Explicit too (their level stays unknown, which fails
  // every ceiling), and the spellings that are not adult-only are not.
  it("theSpacedAdultOnlyLabelsAreExplicit", () => {
    for (const rating of [
      "AU R",
      "SG R21",
      "TH 19",
      "au r",
      "Rated SG R21",
      "PG/AU R",
    ]) {
      expect(isExplicit(rating)).toBe(true);
      expect(ratingTierOf(movie(idOf(1), { rating }), null)).toBe("explicit");
    }
    for (const rating of [
      "AU PG",
      "AU M",
      "SG M18",
      "KR 15",
      "KR 19",
      "JP 19",
      "JP 20",
      "TH 18",
      "US R",
      "TV MA",
    ]) {
      expect(isExplicit(rating)).toBe(false);
    }
    expect(ratingLevelOf("SG R21")).toBeNull();
  });

  it("theAustralianPgOverrideIsTen", () => {
    for (const spelling of ["AU-PG", "AU:PG", "au-pg", "AU/PG", "AU - PG"]) {
      expect(ratingLevelOf(spelling)).toBe(2);
    }
    expect(ratingTierOf(kidsMovie("AU-PG"), null)).toBe("family");
    // The XML has AU PG at 15 and AU M at 15: the override touches PG only.
    expect(ratingLevelOf("AU-M")).toBe(5);
  });

  // #1006, owner decision 2026-11-23: a bare age has no system, so it caps at Family and is never kids.
  it("aBareAgeIsFamilyCappedNotKids", () => {
    for (const age of ["0", "6", "6+", "7", "7+", "10"]) {
      expect(ratingLevelOf(age)).toBe(2);
      expect(ratingTierOf(kidsMovie(age), null)).toBe("family");
      expect(passesKidCeiling(kidsMovie(age), null, null)).toBe(false);
    }
    expect(ratingLevelOf("12")).toBe(3);
    expect(ratingLevelOf("16+")).toBe(5);
    expect(ratingLevelOf("18+")).toBe(6);
    expect(ratingLevelOf("TV-Y/6")).toBe(2);
    // A country prefix names the system: DE-6 is the XML's DVB 6.
    expect(ratingLevelOf("DE-6")).toBe(1);
    expect(ratingTierOf(kidsMovie("DE-6"), null)).toBe("kids");
  });

  // #1006, owner decision 2026-11-23 (confirmed 2026-11-27): the 17+ band is level 6 (18), bare or prefixed; 16 is 5.
  it("aMinimumAgeOfSeventeenIsLevelSixNotFive", () => {
    for (const rating of ["17", "17+", "DE-17", "DE-17+", "DE:17", "fr/17"]) {
      expect(ratingLevelOf(rating)).toBe(6);
    }
    for (const rating of ["15", "16", "16+", "DE-16"]) {
      expect(ratingLevelOf(rating)).toBe(5);
    }
    expect(passesKidCeiling(kidsMovie("17"), null, "R")).toBe(false);
  });

  it("unknownAndUnratedStayAdult", () => {
    const unknown = [
      null,
      "",
      "NR",
      "Not Rated",
      "Unrated",
      "Passed",
      "Approved",
      "CA-E",
      "CA-Exempt",
      "E",
      "DE-NR",
      "XX-12",
      "DE-6/XX",
      ...["U/A 13+", "B-15", "B", "10AP", "T"],
      ...[
        "GB-12PG",
        "FSK-7",
        "JP-PG15",
        "AU-MA16+",
        "UK:",
        "FSK",
        "ab",
        "ab 7",
        "DE-12A",
      ],
    ];
    for (const rating of unknown) {
      const entry = kidsMovie(rating);
      expect({ rating, level: ratingLevelOf(rating) }).toEqual({
        rating,
        level: null,
      });
      expect(ratingTierOf(entry, null)).toBe("adult");
      expect(admits(entry, null)).toBe(false);
    }
  });

  it("thePg13AliasIsThree", () => {
    expect(ratingLevelOf("PG13")).toBe(3);
    expect(ratingLevelOf("SG-PG13")).toBe(3);
  });

  // TV and PG are country codes too (Tuvalu, Papua New Guinea): the table has neither, and US names read first.
  it("tv14IsNeverReadAsTuvalu", () => {
    const codes = new Set(ANDROID_TV_SYSTEMS.flatMap((s) => s.countries));
    for (const code of ["TV", "PG", "NC", "US"]) {
      expect(codes.has(code)).toBe(false);
    }
    expect(ratingLevelOf("TV-14")).toBe(4);
    expect(ratingLevelOf("TV-14/TV-MA")).toBe(6);
    expect(ratingLevelOf("PG-13/R")).toBe(5);
  });

  // LOW 2 of the #987 review: one prefix rule for the level and the explicit check, so a `/` prefix fails up too.
  it("everyCountrySeparatorAlsoReadsAnExplicitRating", () => {
    for (const rating of [
      "GB/R18",
      "DE/X18+",
      "AU/X18+",
      "de:r18",
      "GB - R18",
      "gb / r18",
      "NZ/AO",
      "ES/X",
      "NC - 17",
      "NC -17",
      "NC-  17",
      "NC\t-\t17",
      "R/NC - 17",
      "GB-NC - 17",
      "R - 18",
    ]) {
      expect({ rating, explicit: isExplicit(rating) }).toEqual({
        rating,
        explicit: true,
      });
    }
    for (const rating of [
      "TV-14/TV-MA",
      "PG-13/R",
      "DE/18",
      "TV-MA",
      "R/TV-MA",
    ]) {
      expect({ rating, explicit: isExplicit(rating) }).toEqual({
        rating,
        explicit: false,
      });
    }
    expect(ratingLevelOf("TV-14/TV-MA")).toBe(6);
    expect(ratingLevelOf("NZ/AO")).toBe(7);
  });

  it("aCombinedCountryRatingTakesItsHighestPart", () => {
    expect(ratingLevelOf("NL-12/NL-16")).toBe(5);
    expect(ratingLevelOf("DE-6/DE-18")).toBe(6);
    expect(ratingLevelOf("BR-14/TV-PG")).toBe(4);
    expect(ratingLevelOf("DE-6/GB-U")).toBe(1);
    expect(ratingLevelOf("DE-6/GB-12PG")).toBeNull();
  });

  // An unprefixed spelling found in more than one country takes the highest level; a single letter, a bare number and an
  // exempt rating need their country prefix.
  it("anUnprefixedSpellingIsUnambiguousOrTakesItsHighest", () => {
    expect(ratingLevelOf("SAM 13")).toBe(3);
    expect(ratingLevelOf("SAM13")).toBe(3);
    expect(ratingLevelOf("GA")).toBe(2); // a bare all-ages word is Family at most (#987)
    expect(ratingLevelOf("BR-GA")).toBe(0);
    expect(ratingLevelOf("PG-12")).toBe(3);
    expect(ratingLevelOf("NC16")).toBe(5);
    expect(ratingLevelOf("X-Rated")).toBe(7);
    expect(ratingLevelOf("P")).toBeNull();
    expect(ratingLevelOf("L")).toBeNull();
    // US-first: unprefixed PG is the US PG (CA PG is 14 in the XML), C and M stay at their strictest.
    expect(ratingLevelOf("PG")).toBe(2);
    expect(ratingLevelOf("CA-PG")).toBe(4);
    expect(ratingLevelOf("C")).toBe(5);
    expect(ratingLevelOf("CA-C")).toBe(0);
  });

  it("anXmlRatingAtAgeEighteenOrAboveIsNeverBelowAdult", () => {
    eachRating((key, hint) => {
      if (hint >= 18) {
        const level = ratingLevelOf(key);
        expect(level).not.toBeNull();
        expect(level as number).toBeGreaterThanOrEqual(6);
      }
    });
  });
});
