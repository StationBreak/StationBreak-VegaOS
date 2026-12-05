// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { idOf, movie } from "../../testing/snapshots";
import { ratingLevelOf } from "../ratingMap";
import { ratingTierOf, type RatingTier } from "../ratingTier";

// Ported from NonUsRatingVectors.kt: named non-US rating vectors (#987), written BY HAND from the issue's ladder and the ages
// of the Android TV ratings (not read from the tables, not computed by the rating map). The ladder: 0 ALL, 1 is ages 1 to 7,
// 2 is 8 to 10, 3 is 11 to 13, 4 is 14, 5 is 15 to 16, 6 is 17 and up (kid-hold-14, #1006), 7 is Explicit. `null` is unknown,
// so adult. `kid-hold-10.json` holds the full table; this is the part a person can read and check against the ages.
type Row = readonly [string, number | null];

const GROUPS: ReadonlyArray<readonly [string, ReadonlyArray<Row>]> = [
  [
    "AR",
    [
      ["AR-ATP", 0],
      ["AR-SAM 13", 3],
      ["AR-SAM13", 3],
      ["AR-SAM 16", 5],
      ["AR-SAM 18", 6],
    ],
  ],
  [
    "AU",
    [
      ["AU-P", 1],
      ["AU-C", 1],
      ["AU-G", 0],
      ["AU-PG", 2],
      ["AU-M", 5],
      ["AU-MA", 5],
      ["AU-AV", 5],
      ["AU-R", 7],
    ],
  ],
  [
    "BR",
    [
      ["BR-L", 0],
      ["BR-GA", 0],
      ["BR-10", 2],
      ["BR-PG-10", 2],
      ["BR-12", 3],
      ["BR-14", 4],
      ["BR-16", 5],
      ["BR-18", 6],
    ],
  ],
  [
    "CA",
    [
      ["CA-C", 0],
      ["CA-G", 0],
      ["CA-C8", 2],
      ["CA-8ANS+", 2],
      ["CA-PG", 4],
      ["CA-14+", 4],
      ["CA-13ANS+", 3],
      ["CA-16ANS+", 5],
      ["CA-18+", 6],
      ["CA-18ANS+", 6],
      ["CA-E", null],
      ["CA-EXEMPT", null],
      ["EXEMPT", null],
    ],
  ],
  [
    "DE",
    [
      ["DE-4", 1],
      ["DE-6", 1],
      ["DE-7", 1],
      ["DE-8", 2],
      ["DE-10", 2],
      ["DE-11", 3],
      ["DE-12", 3],
      ["DE-13", 3],
      ["DE-14", 4],
      ["DE-15", 5],
      ["DE-16", 5],
      ["DE-17", 6],
      ["DE-18", 6],
      ["DE-19", null],
      ["DE-20", null],
      ["DE-12+", 3],
    ],
  ],
  [
    "NL",
    [
      ["NL-6", 1],
      ["NL-9", 2],
      ["NL-12", 3],
      ["NL-14", 4],
      ["NL-16", 5],
      ["NL-18", 6],
    ],
  ],
  [
    "CN and JP",
    [
      ["CN-6", 1],
      ["CN-18", 6],
      ["JP-6", 1],
      ["JP-12", 3],
      ["JP-15", 5],
      ["JP-18", 6],
    ],
  ],
  [
    "JP adult",
    [
      ["JP-19", 6],
      ["JP-20", 6],
    ],
  ],
  [
    "ES",
    [
      ["ES-ALL", 0],
      ["ES-7", 1],
      ["ES-12", 3],
      ["ES-16", 5],
      ["ES-18", 6],
      ["ES-CHILDREN", 3],
      ["ES-C", 3],
      ["ES-X", 7],
      ["ES-X-RATED", 7],
    ],
  ],
  [
    "FR",
    [
      ["FR-U", 0],
      ["FR-UNIVERSAL", 0],
      ["FR-10", 2],
      ["FR-12", 3],
      ["FR-16", 5],
      ["FR-18", 6],
    ],
  ],
  [
    "KR",
    [
      ["KR-ALL", 0],
      ["KR-7", 1],
      ["KR-12", 3],
      ["KR-15", 5],
      ["KR-19", 6],
    ],
  ],
  [
    "NZ",
    [
      ["NZ-G", 0],
      ["NZ-PGR", 2],
      ["NZ-AO", 7],
      ["NZ-16", 5],
    ],
  ],
  [
    "SG",
    [
      ["SG-G", 0],
      ["SG-PG", 2],
      ["SG-PG13", 3],
      ["SG-NC16", 5],
      ["SG-M18", 6],
      ["SG-R21", 7],
    ],
  ],
  [
    "TH",
    [
      ["TH-4", 1],
      ["TH-6", 1],
      ["TH-10", 2],
      ["TH-13", 3],
      ["TH-15", 5],
      ["TH-18", 6],
      ["TH-19", 7],
    ],
  ],
  [
    "issue",
    [
      ["18", 6],
      ["18+", 6],
      ["XXX", 7],
      ["TV-14", 4],
      ["PG13", 3],
      ["PG-13", 3],
      ["GP", 2],
      ["12", 3],
      ["TV-14/TV-MA", 6],
      ["Rated PG", 2],
    ],
  ],
  [
    "bare ages",
    [
      ["0", 2],
      ["6", 2],
      ["6+", 2],
      ["7", 2],
      ["7+", 2],
      ["10", 2],
      ["TV-Y/6", 2],
    ],
  ],
  [
    "lists",
    [
      ["DE-12/DE-16", 5],
      ["PG-13/R", 5],
      ["DE-12/FSK 16", 5],
      ["DE-12/FSK-7", null],
      ["AU-PG/AU-R", 7],
    ],
  ],
  [
    "unprefixed",
    [
      ["ATP", 2],
      ["UNIVERSAL", 2],
      ["C8", 2],
      ["PGR", 2],
      ["SAM 13", 3],
      ["13ANS+", 3],
      ["PG-14", 4],
      ["NC16", 5],
      ["M18", 6],
      ["R21", 7],
      ["X-RATED", 7],
    ],
  ],
];

describe("NonUsRatingVectors", () => {
  it.each(GROUPS)("%s", (group, rows) => {
    for (const [rating, level] of rows) {
      expect({ group, rating, level: ratingLevelOf(rating) }).toEqual({
        group,
        rating,
        level,
      });
    }
  });

  it("oddSpellingsOfOneRatingAgree", () => {
    for (const spelling of [
      "DE-12",
      "de-12",
      "De-12",
      "de:12",
      "DE:12",
      "DE: 12",
      "de/12",
      "  DE-12 ",
      "DE\u201312",
    ]) {
      expect({ spelling, level: ratingLevelOf(spelling) }).toEqual({
        spelling,
        level: 3,
      });
    }
    for (const spelling of [
      "AU-PG",
      "au-pg",
      "AU:PG",
      "au/pg",
      "Rated AU-PG",
    ]) {
      expect({ spelling, level: ratingLevelOf(spelling) }).toEqual({
        spelling,
        level: 2,
      });
    }
  });

  // Ratings no board defines stay unknown, so adult (#987). Single letters mean something different in each country, so
  // they need a country prefix.
  it("ratingsNoBoardDefinesStayUnknown", () => {
    for (const rating of [
      "GB-12PG",
      "FSK-7",
      "JP-PG15",
      "AU-MA16+",
      "UK:",
      "FSK",
      "ab",
      "AU PG",
      "P",
      "L",
      "E",
      "T",
      "B",
      "U/A 13+",
      "B-15",
      "10AP",
      "NR",
      "Not Rated",
      "Unrated",
      "Passed",
      "Approved",
      "",
      "   ",
    ]) {
      expect({ rating, level: ratingLevelOf(rating) }).toEqual({
        rating,
        level: null,
      });
    }
    expect(ratingLevelOf(null)).toBeNull();
  });

  // The Explicit tier of these rows (NZ-AO, ES-X) is the Holds port's; here they are level 7, which no hold at kid-hold-7
  // reads as anything below adult.
  it("theTiersOfAKidsGenreTitleAtEachEdge", () => {
    const tiers: ReadonlyArray<readonly [string, RatingTier]> = [
      ["DE-6", "kids"],
      ["AU-G", "kids"],
      ["BR-L", "kids"],
      // A bare age has no system: never kids.
      ["6", "family"],
      ["AU-PG", "family"],
      ["DE-10", "family"],
      ["DE-12", "teen"],
      ["KR-12", "teen"],
      ["DE-16", "adult"],
      ["DE-18", "adult"],
      ["FSK 16", "adult"],
      ["CA-EXEMPT", "adult"],
    ];
    for (const [rating, tier] of tiers) {
      const title = movie(idOf(1), { rating, genres: ["Kids"] });
      expect({ rating, tier: ratingTierOf(title, null) }).toEqual({
        rating,
        tier,
      });
    }
  });
});
