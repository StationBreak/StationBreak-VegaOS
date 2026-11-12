// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CatalogManifest } from "./catalogManifest";

/**
 * The starter catalog as it shipped at version 2, frozen. Never edit it: a key or number that shipped here is kept or
 * retired, and any change to what a recipe airs needs a newer catalog version (see `catalogManifest.test.ts`). Version
 * 2 kept every version 1 key and number and added the kids' genre exclusions (every spelling in `KIDS_GENRES`) to every
 * recipe outside the Kids band, so only their fingerprints differ from `CATALOG_MANIFEST_V1`.
 */
export const CATALOG_MANIFEST_V2: CatalogManifest = {
  version: 2,
  recipes: new Map([
    [
      "little-farm",
      {
        number: 4,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y",
        fingerprint: "3cd7c71578808ae4",
      },
    ],
    [
      "sing-along-station",
      {
        number: 8,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "17cac4f51c8af4f0",
      },
    ],
    [
      "once-upon",
      {
        number: 12,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "6b3d7fd1eb6119cf",
      },
    ],
    [
      "saturday-morning",
      {
        number: 16,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "23650ece2268a9f5",
      },
    ],
    [
      "backyard-fort",
      {
        number: 20,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "51817635b16a48f3",
      },
    ],
    [
      "critter-channel",
      {
        number: 24,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "6df01c517ba1b3f7",
      },
    ],
    [
      "robot-factory",
      {
        number: 28,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "37387f6d2e7bc0b9",
      },
    ],
    [
      "hey-science",
      {
        number: 32,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "2b6c5a3622e8c023",
      },
    ],
    [
      "rainy-day-matinee",
      {
        number: 36,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "3e7fcca2b0a81137",
      },
    ],
    [
      "little-spirits",
      {
        number: 40,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "99642024c4e0850f",
      },
    ],
    [
      "lights-out",
      {
        number: 44,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y",
        fingerprint: "953ae4c2ce45b3fd",
      },
    ],
    [
      "pocket-heroes",
      {
        number: 48,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "e7bc8ae5dba58de1",
      },
    ],
    [
      "flipbook",
      {
        number: 52,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "f8d1834ab87b8b90",
      },
    ],
    [
      "snowglobe",
      {
        number: 56,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "732fb2111b1efc7d",
      },
    ],
    [
      "giggle-garage",
      {
        number: 60,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "6ba1c482fafbe3cb",
      },
    ],
    [
      "wheels-and-whistles",
      {
        number: 64,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y",
        fingerprint: "ba831b9c4164258f",
      },
    ],
    [
      "small-sleuths",
      {
        number: 68,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "bcdeb466c0f1d99f",
      },
    ],
    [
      "tall-tales-club",
      {
        number: 72,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "b751a90f3d322816",
      },
    ],
    [
      "spooky-sleepover",
      {
        number: 76,
        band: "kids",
        optIn: false,
        maxRating: "PG",
        fingerprint: "590661c28b36064c",
      },
    ],
    [
      "tiny-chefs",
      {
        number: 80,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "d64422e0384d2a24",
      },
    ],
    [
      "laugh-track",
      {
        number: 102,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "eb303b83b85c2659",
      },
    ],
    [
      "punchline",
      {
        number: 106,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "b44ce27e41355d6f",
      },
    ],
    [
      "rabbit-ears",
      {
        number: 110,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "9de5d31672e0fff2",
      },
    ],
    [
      "shag-carpet",
      {
        number: 114,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "435f464e9c2278a7",
      },
    ],
    [
      "neon-decade",
      {
        number: 118,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "b0ebec8f82e43c19",
      },
    ],
    [
      "dial-up",
      {
        number: 122,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "f1f986df11b5d943",
      },
    ],
    [
      "flip-phone",
      {
        number: 126,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "c35e30a801cf5315",
      },
    ],
    [
      "binge-row",
      {
        number: 130,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "6ba693f5de736cdf",
      },
    ],
    [
      "fresh-cut",
      {
        number: 134,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "d8441da6e6015989",
      },
    ],
    [
      "glass-house",
      {
        number: 138,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "489cce06eb6ce400",
      },
    ],
    [
      "game-night",
      {
        number: 142,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "acd8913f147ea7fe",
      },
    ],
    [
      "couch-talk",
      {
        number: 146,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "58ef8d7d3e5cd658",
      },
    ],
    [
      "matinee-tears",
      {
        number: 150,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "adac5b86867ffe88",
      },
    ],
    [
      "sideline",
      {
        number: 154,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "4c5b61189817bedc",
      },
    ],
    [
      "spoof-central",
      {
        number: 158,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "b77a23171c68459b",
      },
    ],
    [
      "date-night",
      {
        number: 162,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "3b5727afa247dd10",
      },
    ],
    [
      "open-road",
      {
        number: 166,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "725334539683aea9",
      },
    ],
    [
      "simmer",
      {
        number: 170,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "4edf69e3ae2e8d17",
      },
    ],
    [
      "fixer-hour",
      {
        number: 174,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "6512a5283f832765",
      },
    ],
    [
      "backstage-pass",
      {
        number: 178,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "2422b8c33eb9c9b3",
      },
    ],
    [
      "always-december",
      {
        number: 182,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "76c247aa970d93a5",
      },
    ],
    [
      "curtain-call",
      {
        number: 186,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "66c465540914af9c",
      },
    ],
    [
      "prestige",
      {
        number: 204,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "2ab5499c81fc8e26",
      },
    ],
    [
      "cold-case-cable",
      {
        number: 208,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "4274eb21d46f5c57",
      },
    ],
    [
      "order-in-the-court",
      {
        number: 212,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "07de9adcdea9f16f",
      },
    ],
    [
      "code-blue",
      {
        number: 216,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "a23da012123d57d6",
      },
    ],
    [
      "silver-screen",
      {
        number: 220,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "eec515ed1014bbeb",
      },
    ],
    [
      "dead-drop",
      {
        number: 224,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "2596afd48811eacb",
      },
    ],
    [
      "big-rumble",
      {
        number: 228,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "092763a2432ef214",
      },
    ],
    [
      "kung-fu-theater",
      {
        number: 232,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "7224c875f60dc4d4",
      },
    ],
    [
      "docs-and-dusters",
      {
        number: 236,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "6f77e3b6004cdc70",
      },
    ],
    [
      "front-lines",
      {
        number: 240,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "9c6102afd529e974",
      },
    ],
    [
      "dusty-trails",
      {
        number: 244,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "2eee1924c79898aa",
      },
    ],
    [
      "noir-nights",
      {
        number: 248,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "b091df5d0f50b5bd",
      },
    ],
    [
      "corsets-and-candlelight",
      {
        number: 252,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "ed19d59ea0305542",
      },
    ],
    [
      "case-files",
      {
        number: 256,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "768faa47fa88f3ee",
      },
    ],
    [
      "life-stories",
      {
        number: 260,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "76c2aa2cc02bec2a",
      },
    ],
    [
      "disaster-zone",
      {
        number: 264,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "9f57f8850737df94",
      },
    ],
    [
      "starport",
      {
        number: 304,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "d7a7078b5a5e6384",
      },
    ],
    [
      "dragons-and-doorways",
      {
        number: 308,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "8b5f887382eb7d4a",
      },
    ],
    [
      "rubber-suit-theatre",
      {
        number: 312,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "f76bf2459c57bdab",
      },
    ],
    [
      "midnight-projector",
      {
        number: 316,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "9d394072604efb91",
      },
    ],
    [
      "the-cheap-seats",
      {
        number: 320,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "36b3231e61f4b947",
      },
    ],
    [
      "drive-in-double",
      {
        number: 324,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "5692b67bffbfa417",
      },
    ],
    [
      "cape-and-cowl",
      {
        number: 328,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "35fb3f5b2745fd49",
      },
    ],
    [
      "cult-following",
      {
        number: 332,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "4fdd05a6832fe2d7",
      },
    ],
    [
      "shuffle-and-groan",
      {
        number: 336,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "feea760262491eba",
      },
    ],
    [
      "jack-o-lantern-lounge",
      {
        number: 340,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "fc67ee48c4e7607f",
      },
    ],
    [
      "campfire-tales",
      {
        number: 344,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "e4ac1334bf233acb",
      },
    ],
    [
      "paradox",
      {
        number: 348,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "07f1f6d62220e9d0",
      },
    ],
    [
      "neon-rain",
      {
        number: 352,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "6060aedb62e8f114",
      },
    ],
    [
      "deep-space-drift",
      {
        number: 356,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "0f3ec7e58d86d442",
      },
    ],
    [
      "creature-feature",
      {
        number: 360,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "ccf9bbd018a38aca",
      },
    ],
    [
      "end-times",
      {
        number: 364,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "adda08073bfb5fe9",
      },
    ],
    [
      "haunted-house",
      {
        number: 368,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "d14de1dffa20bb0f",
      },
    ],
    [
      "twist-ending",
      {
        number: 372,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "e847e0d958bbd80a",
      },
    ],
    [
      "gallows-humor",
      {
        number: 376,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "46305458d6f50a55",
      },
    ],
    [
      "tokyo-after-school",
      {
        number: 404,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "6069ed1f8ab41d75",
      },
    ],
    [
      "giant-robot-hour",
      {
        number: 408,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "99d971236cb417e7",
      },
    ],
    [
      "power-level",
      {
        number: 412,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "696fc1cacf5677a6",
      },
    ],
    [
      "tea-time",
      {
        number: 416,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "2da829b84d584b61",
      },
    ],
    [
      "whodunit-isles",
      {
        number: 420,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "62661340476c7edc",
      },
    ],
    [
      "continental-drift",
      {
        number: 424,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "ccef94443bf8352b",
      },
    ],
    [
      "seoul-sundays",
      {
        number: 428,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "2d7ee56919ca3dea",
      },
    ],
    [
      "masala-hour",
      {
        number: 432,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "774fb7d752bcf200",
      },
    ],
    [
      "telenovela-tonight",
      {
        number: 436,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "c8c9af2460f1ed3d",
      },
    ],
    [
      "cherry-blossom-hour",
      {
        number: 440,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "64d6681a56eb44f2",
      },
    ],
    [
      "after-hours",
      {
        number: 504,
        band: "premium",
        optIn: true,
        maxRating: null,
        fingerprint: "a2970659f059bba8",
      },
    ],
    [
      "graveyard-shift",
      {
        number: 508,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "66a44c255770ef59",
      },
    ],
    [
      "one-season-only",
      {
        number: 512,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "7b7d0c18494b4464",
      },
    ],
    [
      "cartoons-after-dark",
      {
        number: 516,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "63b51b54eb5595e5",
      },
    ],
    [
      "family-business",
      {
        number: 520,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "ea34f5ddb06b3b64",
      },
    ],
    [
      "anthology-hour",
      {
        number: 524,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "524538927dd43a1f",
      },
    ],
    [
      "satire-desk",
      {
        number: 528,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "36455abfcbe4981a",
      },
    ],
    [
      "directors-chair",
      {
        number: 532,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "d58d9342f1e0bb70",
      },
    ],
  ]),
  leftovers: new Map([
    ["kids-odds-and-ends", { number: 99, maxRating: "PG" }],
    ["odds-and-ends", { number: 199, maxRating: null }],
  ]),
};
