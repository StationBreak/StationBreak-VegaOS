// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
//
// Copyright (C) 2015 The Android Open Source Project
//
// Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with
// the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
// Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on
// an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied. See the License for the
// specific language governing permissions and limitations under the License.
//
// Source: https://android.googlesource.com/platform/packages/apps/TV/+/4e256ebdeb1333af4f2b9832d61078965e4a672f/ratings/
// (res/xml/tv_content_rating_systems.xml, blob 361393f5728921ff08c73b0e65224b70a478fba8, and
// res/values/rating_system_strings.xml, blob 9922cb1cd6652de5205ec7eab4a4007891a6024e).
// Derived: fixed rating table. Names upper-cased, the rating ID's suffix added as a second spelling, the US systems,
// the sub-ratings and the duplicate DTMB block left out. See NOTICE.

// Ported from AndroidTvRatingSystems.kt. The non-US rating systems of the Android TV ratings XML (#987, Apache-2.0, see the
// notice above), as the XML has them: per system its ISO 3166 country codes, and per rating its `contentAgeHint` and its
// spellings (the XML title, then the suffix of the rating's ID when it differs, both upper-cased). Data only:
// `countryRatingTables.ts` turns the hints into ladder levels and holds the StationBreak overrides. The US systems are
// left out (the US ladder reads them), so are the sub-ratings (D, L, S, V). A rating the XML does not have is not here;
// do not add one from another source (#987: no MovieLabs, Jellyfin, MediaPortal or TMDb tables). The rows are the Fire
// port's, unchanged.
//
// Provenance: converted from stationbreaktv `core/engine/src/commonMain/kotlin/tv/stationbreak/core/engine/
// AndroidTvRatingSystems.kt` as of commit 07fbfd660 (last changed there by a72269c47, #1125), by a one-off script that read
// each `system(...)` block and each `rating(ageHint, names...)` call and wrote them out as the objects below, in the same
// order (14 systems, 132 ratings; the script is not kept). Fire's own file says: "the rows were generated from the XML by
// a reader outside the repository, and on 2026-11-23 a second reader, also outside it, re-fetched both files and compared
// every (country, spelling) entry's age hint here with the XML's `contentAgeHint`. 500 entries, 0 mismatches. Both readers
// parse the XML with a standard XML parser, resolve `@string/` titles from the strings file, and take a rating ID's suffix
// after its system name." `androidTvRatings.test.ts` checks every row's level and that there are over 500 spellings.

/** One rating: the XML's `contentAgeHint` and its spellings. */
export interface AndroidTvRating {
  readonly ageHint: number;
  readonly names: readonly string[];
}

/** One rating system: the countries it is for and its ratings. */
export interface AndroidTvSystem {
  readonly countries: readonly string[];
  readonly ratings: readonly AndroidTvRating[];
}

export const ANDROID_TV_SYSTEMS: readonly AndroidTvSystem[] = [
  // AR_TV
  {
    countries: ["AR"],
    ratings: [
      { ageHint: 0, names: ["ATP"] },
      { ageHint: 13, names: ["SAM 13"] },
      { ageHint: 16, names: ["SAM 16"] },
      { ageHint: 18, names: ["SAM 18"] },
    ],
  },
  // AU_TV
  {
    countries: ["AU"],
    ratings: [
      { ageHint: 2, names: ["P"] },
      { ageHint: 5, names: ["C"] },
      { ageHint: 0, names: ["G"] },
      { ageHint: 15, names: ["PG"] },
      { ageHint: 15, names: ["M"] },
      { ageHint: 15, names: ["MA"] },
      { ageHint: 15, names: ["AV"] },
      { ageHint: 18, names: ["R"] },
    ],
  },
  // BR_TV
  {
    countries: ["BR"],
    ratings: [
      { ageHint: 0, names: ["GA", "L"] },
      { ageHint: 10, names: ["PG-10", "10"] },
      { ageHint: 12, names: ["PG-12", "12"] },
      { ageHint: 14, names: ["PG-14", "14"] },
      { ageHint: 16, names: ["PG-16", "16"] },
      { ageHint: 18, names: ["PG-18", "18"] },
    ],
  },
  // CA_TV_EN
  {
    countries: ["CA"],
    ratings: [
      { ageHint: 0, names: ["E", "EXEMPT"] },
      { ageHint: 0, names: ["C"] },
      { ageHint: 8, names: ["C8"] },
      { ageHint: 0, names: ["G"] },
      { ageHint: 14, names: ["PG"] },
      { ageHint: 14, names: ["14+", "14"] },
      { ageHint: 18, names: ["18+", "18"] },
    ],
  },
  // CA_TV_FR
  {
    countries: ["CA"],
    ratings: [
      { ageHint: 0, names: ["E"] },
      { ageHint: 0, names: ["G"] },
      { ageHint: 8, names: ["8ANS+", "8"] },
      { ageHint: 13, names: ["13ANS+", "13"] },
      { ageHint: 16, names: ["16ANS+", "16"] },
      { ageHint: 18, names: ["18ANS+", "18"] },
    ],
  },
  // DTMB
  {
    countries: ["CN"],
    ratings: [
      { ageHint: 4, names: ["4"] },
      { ageHint: 5, names: ["5"] },
      { ageHint: 6, names: ["6"] },
      { ageHint: 7, names: ["7"] },
      { ageHint: 8, names: ["8"] },
      { ageHint: 9, names: ["9"] },
      { ageHint: 10, names: ["10"] },
      { ageHint: 11, names: ["11"] },
      { ageHint: 12, names: ["12"] },
      { ageHint: 13, names: ["13"] },
      { ageHint: 14, names: ["14"] },
      { ageHint: 15, names: ["15"] },
      { ageHint: 16, names: ["16"] },
      { ageHint: 17, names: ["17"] },
      { ageHint: 18, names: ["18"] },
    ],
  },
  // DVB
  {
    countries: [
      "AM",
      "BG",
      "CH",
      "DE",
      "DK",
      "FI",
      "GR",
      "HU",
      "ID",
      "IE",
      "IL",
      "IS",
      "MY",
      "NL",
      "NZ",
      "PL",
      "PT",
      "RO",
      "RU",
      "RS",
      "SI",
      "TH",
      "TR",
      "TW",
      "UA",
    ],
    ratings: [
      { ageHint: 4, names: ["4"] },
      { ageHint: 5, names: ["5"] },
      { ageHint: 6, names: ["6"] },
      { ageHint: 7, names: ["7"] },
      { ageHint: 8, names: ["8"] },
      { ageHint: 9, names: ["9"] },
      { ageHint: 10, names: ["10"] },
      { ageHint: 11, names: ["11"] },
      { ageHint: 12, names: ["12"] },
      { ageHint: 13, names: ["13"] },
      { ageHint: 14, names: ["14"] },
      { ageHint: 15, names: ["15"] },
      { ageHint: 16, names: ["16"] },
      { ageHint: 17, names: ["17"] },
      { ageHint: 18, names: ["18"] },
    ],
  },
  // ES_DVB
  {
    countries: ["ES"],
    ratings: [
      { ageHint: 0, names: ["ALL"] },
      { ageHint: 12, names: ["CHILDREN", "C"] },
      { ageHint: 18, names: ["X-RATED", "X"] },
      { ageHint: 4, names: ["4"] },
      { ageHint: 5, names: ["5"] },
      { ageHint: 6, names: ["6"] },
      { ageHint: 7, names: ["7"] },
      { ageHint: 8, names: ["8"] },
      { ageHint: 9, names: ["9"] },
      { ageHint: 10, names: ["10"] },
      { ageHint: 11, names: ["11"] },
      { ageHint: 12, names: ["12"] },
      { ageHint: 13, names: ["13"] },
      { ageHint: 14, names: ["14"] },
      { ageHint: 15, names: ["15"] },
      { ageHint: 16, names: ["16"] },
      { ageHint: 17, names: ["17"] },
      { ageHint: 18, names: ["18"] },
    ],
  },
  // FR_DVB
  {
    countries: ["FR"],
    ratings: [
      { ageHint: 0, names: ["UNIVERSAL", "U"] },
      { ageHint: 4, names: ["4"] },
      { ageHint: 5, names: ["5"] },
      { ageHint: 6, names: ["6"] },
      { ageHint: 7, names: ["7"] },
      { ageHint: 8, names: ["8"] },
      { ageHint: 9, names: ["9"] },
      { ageHint: 10, names: ["10"] },
      { ageHint: 11, names: ["11"] },
      { ageHint: 12, names: ["12"] },
      { ageHint: 13, names: ["13"] },
      { ageHint: 14, names: ["14"] },
      { ageHint: 15, names: ["15"] },
      { ageHint: 16, names: ["16"] },
      { ageHint: 17, names: ["17"] },
      { ageHint: 18, names: ["18"] },
    ],
  },
  // ISDB
  {
    countries: ["JP"],
    ratings: [
      { ageHint: 4, names: ["4"] },
      { ageHint: 5, names: ["5"] },
      { ageHint: 6, names: ["6"] },
      { ageHint: 7, names: ["7"] },
      { ageHint: 8, names: ["8"] },
      { ageHint: 9, names: ["9"] },
      { ageHint: 10, names: ["10"] },
      { ageHint: 11, names: ["11"] },
      { ageHint: 12, names: ["12"] },
      { ageHint: 13, names: ["13"] },
      { ageHint: 14, names: ["14"] },
      { ageHint: 15, names: ["15"] },
      { ageHint: 16, names: ["16"] },
      { ageHint: 17, names: ["17"] },
      { ageHint: 18, names: ["18"] },
      { ageHint: 19, names: ["19"] },
      { ageHint: 20, names: ["20"] },
    ],
  },
  // KR_TV
  {
    countries: ["KR"],
    ratings: [
      { ageHint: 0, names: ["ALL"] },
      { ageHint: 7, names: ["7"] },
      { ageHint: 12, names: ["12"] },
      { ageHint: 15, names: ["15"] },
      { ageHint: 19, names: ["19"] },
    ],
  },
  // NZ_TV
  {
    countries: ["NZ"],
    ratings: [
      { ageHint: 0, names: ["G"] },
      { ageHint: 0, names: ["PGR"] },
      { ageHint: 0, names: ["AO"] },
    ],
  },
  // SG_TV
  {
    countries: ["SG"],
    ratings: [
      { ageHint: 0, names: ["G"] },
      { ageHint: 0, names: ["PG"] },
      { ageHint: 13, names: ["PG13"] },
      { ageHint: 16, names: ["NC16"] },
      { ageHint: 18, names: ["M18"] },
      { ageHint: 21, names: ["R21"] },
    ],
  },
  // TH_TV
  {
    countries: ["TH"],
    ratings: [
      { ageHint: 4, names: ["4"] },
      { ageHint: 6, names: ["6"] },
      { ageHint: 10, names: ["10"] },
      { ageHint: 13, names: ["13"] },
      { ageHint: 18, names: ["18"] },
      { ageHint: 19, names: ["19"] },
    ],
  },
];
