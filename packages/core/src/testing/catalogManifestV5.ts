// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CatalogManifest } from "./catalogManifest";

/**
 * The starter catalog as it shipped at version 5 (the catalog gaps, #786). Never edit it: a key or number that shipped
 * here is kept or retired, and any change to what a recipe airs or needs needs a newer catalog version (see
 * `catalogManifest.test.ts`). Version 5 changed no key, number, band, opt-in flag or ceiling and no leftovers recipe. It
 * changed, against `CATALOG_MANIFEST_V4`, Cartoons After Dark (the Animation genre, not Family), Laugh Track (a narrower
 * `notGenres`) and gave the single lanes of a niche theme a lower qualifying bar (`"niche"`). It needs no new rules
 * format and no new hold version.
 */
export const CATALOG_MANIFEST_V5: CatalogManifest = {
  version: 5,
  recipes: new Map([
    [
      "little-farm",
      {
        number: 4,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y",
        fingerprint: "fc1b5701a4525a55",
      },
    ],
    [
      "sing-along-station",
      {
        number: 8,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "6ddd09e00b1dd6d3",
      },
    ],
    [
      "once-upon",
      {
        number: 12,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "d8c2acb8567aebed",
      },
    ],
    [
      "saturday-morning",
      {
        number: 16,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "76676910565b1bb5",
      },
    ],
    [
      "backyard-fort",
      {
        number: 20,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "31a09a11ac771446",
      },
    ],
    [
      "critter-channel",
      {
        number: 24,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "7781914a3fa5b154",
      },
    ],
    [
      "robot-factory",
      {
        number: 28,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "f275ee7b06f36343",
      },
    ],
    [
      "hey-science",
      {
        number: 32,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "9e4d870482fe8e7e",
      },
    ],
    [
      "rainy-day-matinee",
      {
        number: 36,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "3303aa2355f231d5",
      },
    ],
    [
      "little-spirits",
      {
        number: 40,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "2d0a0def9d8fb221",
      },
    ],
    [
      "lights-out",
      {
        number: 44,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y",
        fingerprint: "4a1f12f51b5a8918",
      },
    ],
    [
      "pocket-heroes",
      {
        number: 48,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "1a2b99313a68ee78",
      },
    ],
    [
      "flipbook",
      {
        number: 52,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "9a25e1bf5458fd87",
      },
    ],
    [
      "snowglobe",
      {
        number: 56,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "2f732977257674a5",
      },
    ],
    [
      "giggle-garage",
      {
        number: 60,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "aba11eab595f276f",
      },
    ],
    [
      "wheels-and-whistles",
      {
        number: 64,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y",
        fingerprint: "0a1f70e45b2c03b6",
      },
    ],
    [
      "small-sleuths",
      {
        number: 68,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "7b43d09c597f3acc",
      },
    ],
    [
      "tall-tales-club",
      {
        number: 72,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "87b8abf73ae6ef47",
      },
    ],
    [
      "spooky-sleepover",
      {
        number: 76,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "9b0214dcafe9b654",
      },
    ],
    [
      "tiny-chefs",
      {
        number: 80,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "51332cfbc13befbb",
      },
    ],
    [
      "laugh-track",
      {
        number: 102,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "9145aa75d3f6e423",
      },
    ],
    [
      "punchline",
      {
        number: 106,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "b13332b43f3a4cac",
      },
    ],
    [
      "rabbit-ears",
      {
        number: 110,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "2628ae8e60c13a40",
      },
    ],
    [
      "shag-carpet",
      {
        number: 114,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "f081eb5019ed2e95",
      },
    ],
    [
      "neon-decade",
      {
        number: 118,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "e1d894ec254d4673",
      },
    ],
    [
      "dial-up",
      {
        number: 122,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "5eef4887f15db6d1",
      },
    ],
    [
      "flip-phone",
      {
        number: 126,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "5d399dfcd0d8b14f",
      },
    ],
    [
      "binge-row",
      {
        number: 130,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "411d30e448c60d3d",
      },
    ],
    [
      "fresh-cut",
      {
        number: 134,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "645519526c819ec3",
      },
    ],
    [
      "glass-house",
      {
        number: 138,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "7be863fe99f17066",
      },
    ],
    [
      "game-night",
      {
        number: 142,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "6e179a0c88a9a775",
      },
    ],
    [
      "couch-talk",
      {
        number: 146,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "a505532683a2fc46",
      },
    ],
    [
      "matinee-tears",
      {
        number: 150,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "368b73a8cb9bdc98",
      },
    ],
    [
      "sideline",
      {
        number: 154,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "7806be04ca2f1b1e",
      },
    ],
    [
      "spoof-central",
      {
        number: 158,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "e3e47ce2aa0e6495",
      },
    ],
    [
      "date-night",
      {
        number: 162,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "2209f5cf9ab754eb",
      },
    ],
    [
      "open-road",
      {
        number: 166,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "1dba91a5cc9637da",
      },
    ],
    [
      "simmer",
      {
        number: 170,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "7dd58f899cf1aa0c",
      },
    ],
    [
      "fixer-hour",
      {
        number: 174,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "bd57b63485b3ee31",
      },
    ],
    [
      "backstage-pass",
      {
        number: 178,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "d6ad98730da520d7",
      },
    ],
    [
      "always-december",
      {
        number: 182,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "ab855a64916109be",
      },
    ],
    [
      "curtain-call",
      {
        number: 186,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "286188a1872dc905",
      },
    ],
    [
      "prestige",
      {
        number: 204,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "71fd5d35d76999f4",
      },
    ],
    [
      "cold-case-cable",
      {
        number: 208,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "a9cd82709ba7e103",
      },
    ],
    [
      "order-in-the-court",
      {
        number: 212,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "fa252d216395caf7",
      },
    ],
    [
      "code-blue",
      {
        number: 216,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "96ec0bdf68217f89",
      },
    ],
    [
      "silver-screen",
      {
        number: 220,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "be84597768a4d946",
      },
    ],
    [
      "dead-drop",
      {
        number: 224,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "aa7bce7515776834",
      },
    ],
    [
      "big-rumble",
      {
        number: 228,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "0360769c739fa762",
      },
    ],
    [
      "kung-fu-theater",
      {
        number: 232,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "b9ae7bafd0a34d5c",
      },
    ],
    [
      "docs-and-dusters",
      {
        number: 236,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "c85e801add014fdb",
      },
    ],
    [
      "front-lines",
      {
        number: 240,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "11ebef9b31c586a4",
      },
    ],
    [
      "dusty-trails",
      {
        number: 244,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "d58d1be94860d073",
      },
    ],
    [
      "noir-nights",
      {
        number: 248,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "20777c8096531a6e",
      },
    ],
    [
      "corsets-and-candlelight",
      {
        number: 252,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "1401f1f2a1d9310f",
      },
    ],
    [
      "case-files",
      {
        number: 256,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "677fcf3d7357eecf",
      },
    ],
    [
      "life-stories",
      {
        number: 260,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "06554519b81dabf8",
      },
    ],
    [
      "disaster-zone",
      {
        number: 264,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "337bdd941edcc745",
      },
    ],
    [
      "starport",
      {
        number: 304,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "ae5fca58b26f8622",
      },
    ],
    [
      "dragons-and-doorways",
      {
        number: 308,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "fcb5af333fb17768",
      },
    ],
    [
      "rubber-suit-theatre",
      {
        number: 312,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "eb68db5d4c0b7ef9",
      },
    ],
    [
      "midnight-projector",
      {
        number: 316,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "3fc675d0e6baf23d",
      },
    ],
    [
      "the-cheap-seats",
      {
        number: 320,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "74668bbea98907fd",
      },
    ],
    [
      "drive-in-double",
      {
        number: 324,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "4e57ed465df9713e",
      },
    ],
    [
      "cape-and-cowl",
      {
        number: 328,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "5c2883a43ebfffc4",
      },
    ],
    [
      "cult-following",
      {
        number: 332,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "ea0d7b36fd170ea5",
      },
    ],
    [
      "shuffle-and-groan",
      {
        number: 336,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "ad192c321bc28538",
      },
    ],
    [
      "jack-o-lantern-lounge",
      {
        number: 340,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "ab5d0b80436fc324",
      },
    ],
    [
      "campfire-tales",
      {
        number: 344,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "91435b5974f36a89",
      },
    ],
    [
      "paradox",
      {
        number: 348,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "4fa65cef542e5f50",
      },
    ],
    [
      "neon-rain",
      {
        number: 352,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "244c42e84f4a2cfe",
      },
    ],
    [
      "deep-space-drift",
      {
        number: 356,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "74fc151d98258514",
      },
    ],
    [
      "creature-feature",
      {
        number: 360,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "7022c3683cfc61d6",
      },
    ],
    [
      "end-times",
      {
        number: 364,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "b69844cfd541e1e3",
      },
    ],
    [
      "haunted-house",
      {
        number: 368,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "71691e68239424ae",
      },
    ],
    [
      "twist-ending",
      {
        number: 372,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "3fe9dd4dda531c28",
      },
    ],
    [
      "gallows-humor",
      {
        number: 376,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "899c18573e20e38f",
      },
    ],
    [
      "tokyo-after-school",
      {
        number: 404,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "523110f52d3e3877",
      },
    ],
    [
      "giant-robot-hour",
      {
        number: 408,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "323b6b72dcebbc60",
      },
    ],
    [
      "power-level",
      {
        number: 412,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "0c6da67738956718",
      },
    ],
    [
      "tea-time",
      {
        number: 416,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "4e34dfc60561b94d",
      },
    ],
    [
      "whodunit-isles",
      {
        number: 420,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "12c38428a10242f6",
      },
    ],
    [
      "continental-drift",
      {
        number: 424,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "37dfb5900959f7b2",
      },
    ],
    [
      "seoul-sundays",
      {
        number: 428,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "9a94cb392762e248",
      },
    ],
    [
      "masala-hour",
      {
        number: 432,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "6a1d50911be9ebaa",
      },
    ],
    [
      "telenovela-tonight",
      {
        number: 436,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "e9d6877c071d6107",
      },
    ],
    [
      "cherry-blossom-hour",
      {
        number: 440,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "c2613022c76b1b2c",
      },
    ],
    [
      "after-hours",
      {
        number: 504,
        band: "premium",
        optIn: true,
        maxRating: null,
        fingerprint: "b950e5ab2975802a",
      },
    ],
    [
      "graveyard-shift",
      {
        number: 508,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "26f955e914f591b3",
      },
    ],
    [
      "one-season-only",
      {
        number: 512,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "63f86c86c2814d4d",
      },
    ],
    [
      "cartoons-after-dark",
      {
        number: 516,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "c27804bdc07332bf",
      },
    ],
    [
      "family-business",
      {
        number: 520,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "bc3e5888a64d546e",
      },
    ],
    [
      "anthology-hour",
      {
        number: 524,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "5badaf217d7ab73f",
      },
    ],
    [
      "satire-desk",
      {
        number: 528,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "22eadf8c7d2f6665",
      },
    ],
    [
      "directors-chair",
      {
        number: 532,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "1f1ff49b965f4a7a",
      },
    ],
  ]),
  leftovers: new Map([
    ["kids-odds-and-ends", { number: 99, maxRating: "PG" }],
    ["odds-and-ends", { number: 199, maxRating: null }],
  ]),
};
