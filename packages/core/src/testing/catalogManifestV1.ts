// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CatalogManifest } from "./catalogManifest";
import { CATALOG_MANIFEST_V2 } from "./catalogManifestV2";
import { CATALOG_MANIFEST_V3 } from "./catalogManifestV3";
import { CATALOG_MANIFEST_V4 } from "./catalogManifestV4";
import { CATALOG_MANIFEST_V5 } from "./catalogManifestV5";
import { CATALOG_MANIFEST_V6 } from "./catalogManifestV6";
import { CATALOG_MANIFEST_V7 } from "./catalogManifestV7";
import { CATALOG_MANIFEST_V8 } from "./catalogManifestV8";
import { CATALOG_MANIFEST_V9 } from "./catalogManifestV9";
import { CATALOG_MANIFEST_V10 } from "./catalogManifestV10";
import { CATALOG_MANIFEST_V11 } from "./catalogManifestV11";
import { CATALOG_MANIFEST_V12 } from "./catalogManifestV12";
import { CATALOG_MANIFEST_V13 } from "./catalogManifestV13";
import { CATALOG_MANIFEST_V14 } from "./catalogManifestV14";
import { CATALOG_MANIFEST_V15 } from "./catalogManifestV15";
import { CATALOG_MANIFEST_V16 } from "./catalogManifestV16";
import { CATALOG_MANIFEST_V17 } from "./catalogManifestV17";
import { CATALOG_MANIFEST_V18 } from "./catalogManifestV18";
import { CATALOG_MANIFEST_V19 } from "./catalogManifestV19";
import { CATALOG_MANIFEST_V20 } from "./catalogManifestV20";
import { CATALOG_MANIFEST_V21 } from "./catalogManifestV21";
import { CATALOG_MANIFEST_V22 } from "./catalogManifestV22";
import { CATALOG_MANIFEST_V23 } from "./catalogManifestV23";
import { CATALOG_MANIFEST_V24 } from "./catalogManifestV24";
import { CATALOG_MANIFEST_V25 } from "./catalogManifestV25";
import { CATALOG_MANIFEST_V26 } from "./catalogManifestV26";
import { CATALOG_MANIFEST_V27 } from "./catalogManifestV27";
import { CATALOG_MANIFEST_V28 } from "./catalogManifestV28";
import { CATALOG_MANIFEST_V29 } from "./catalogManifestV29";
import { CATALOG_MANIFEST_V30 } from "./catalogManifestV30";
import { CATALOG_MANIFEST_V31 } from "./catalogManifestV31";
import { CATALOG_MANIFEST_V32 } from "./catalogManifestV32";
import { CATALOG_MANIFEST_V33 } from "./catalogManifestV33";
import { CATALOG_MANIFEST_V34 } from "./catalogManifestV34";

/**
 * The starter catalog as it shipped at version 1, frozen. Never edit it: a key or number that shipped here is kept or
 * retired, and any change to what a recipe airs needs a newer catalog version (see `catalogManifest.test.ts`).
 */
export const CATALOG_MANIFEST_V1: CatalogManifest = {
  version: 1,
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
        fingerprint: "437dc3aad2f9248e",
      },
    ],
    [
      "punchline",
      {
        number: 106,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "f7210bc484834ccc",
      },
    ],
    [
      "rabbit-ears",
      {
        number: 110,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "7d23e5c834149b01",
      },
    ],
    [
      "shag-carpet",
      {
        number: 114,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "3c55aab86371d714",
      },
    ],
    [
      "neon-decade",
      {
        number: 118,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "b4b8dd9ab32793ce",
      },
    ],
    [
      "dial-up",
      {
        number: 122,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "735cee65ca1ff998",
      },
    ],
    [
      "flip-phone",
      {
        number: 126,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "27db676278b0d752",
      },
    ],
    [
      "binge-row",
      {
        number: 130,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "9822700b0fceba3c",
      },
    ],
    [
      "fresh-cut",
      {
        number: 134,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "6b6e8c20b47f35be",
      },
    ],
    [
      "glass-house",
      {
        number: 138,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "32b554142835f7c7",
      },
    ],
    [
      "game-night",
      {
        number: 142,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "270de3e11733d665",
      },
    ],
    [
      "couch-talk",
      {
        number: 146,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "5fc076f2011cff6f",
      },
    ],
    [
      "matinee-tears",
      {
        number: 150,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "df5736047200fef9",
      },
    ],
    [
      "sideline",
      {
        number: 154,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "9de3ad70607cd5db",
      },
    ],
    [
      "spoof-central",
      {
        number: 158,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "b054f65fe8201340",
      },
    ],
    [
      "date-night",
      {
        number: 162,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "d76d5954065e8017",
      },
    ],
    [
      "open-road",
      {
        number: 166,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "da4c1b7c03bbbcde",
      },
    ],
    [
      "simmer",
      {
        number: 170,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "b48f8668f8dcad84",
      },
    ],
    [
      "fixer-hour",
      {
        number: 174,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "21b56320e7758ca2",
      },
    ],
    [
      "backstage-pass",
      {
        number: 178,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "7e3cb825d1ffec08",
      },
    ],
    [
      "always-december",
      {
        number: 182,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "8850469df753cd5c",
      },
    ],
    [
      "curtain-call",
      {
        number: 186,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "b2bea20dd292721b",
      },
    ],
    [
      "prestige",
      {
        number: 204,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "fde2fe2c9b60be9d",
      },
    ],
    [
      "cold-case-cable",
      {
        number: 208,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "142ca0a8c25ebf44",
      },
    ],
    [
      "order-in-the-court",
      {
        number: 212,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "50b2367cf8a0a0cc",
      },
    ],
    [
      "code-blue",
      {
        number: 216,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "7054e53c4527044d",
      },
    ],
    [
      "silver-screen",
      {
        number: 220,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "9f92dede0de07210",
      },
    ],
    [
      "dead-drop",
      {
        number: 224,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "efd8412ec02145f0",
      },
    ],
    [
      "big-rumble",
      {
        number: 228,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "0acabc37f4944d23",
      },
    ],
    [
      "kung-fu-theater",
      {
        number: 232,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "1554bcdaeb023663",
      },
    ],
    [
      "docs-and-dusters",
      {
        number: 236,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "d491cb8d3ad039f7",
      },
    ],
    [
      "front-lines",
      {
        number: 240,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "f2a1b03213b04683",
      },
    ],
    [
      "dusty-trails",
      {
        number: 244,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "93d7bdbe50b851bd",
      },
    ],
    [
      "noir-nights",
      {
        number: 248,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "af9aea91471cffd4",
      },
    ],
    [
      "corsets-and-candlelight",
      {
        number: 252,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "e6b288cc00db5651",
      },
    ],
    [
      "case-files",
      {
        number: 256,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "24e609bc431f0855",
      },
    ],
    [
      "life-stories",
      {
        number: 260,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "e2165b4e48305d49",
      },
    ],
    [
      "disaster-zone",
      {
        number: 264,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "f67a1c0a7ec535a3",
      },
    ],
    [
      "starport",
      {
        number: 304,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "21b43d04cb6b3593",
      },
    ],
    [
      "dragons-and-doorways",
      {
        number: 308,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "ff87fa58627a0069",
      },
    ],
    [
      "rubber-suit-theatre",
      {
        number: 312,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "55a4c549f459482c",
      },
    ],
    [
      "midnight-projector",
      {
        number: 316,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "f7051bbccb539376",
      },
    ],
    [
      "the-cheap-seats",
      {
        number: 320,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "1f5759ae3e045a62",
      },
    ],
    [
      "drive-in-double",
      {
        number: 324,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "a21fcffcc8f5d484",
      },
    ],
    [
      "cape-and-cowl",
      {
        number: 328,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "109c649a11679bfe",
      },
    ],
    [
      "cult-following",
      {
        number: 332,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "117cb711dfec30c4",
      },
    ],
    [
      "shuffle-and-groan",
      {
        number: 336,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "289137b77adcb119",
      },
    ],
    [
      "jack-o-lantern-lounge",
      {
        number: 340,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "e3f0979912a1759a",
      },
    ],
    [
      "campfire-tales",
      {
        number: 344,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "9f28099f3b6595f0",
      },
    ],
    [
      "paradox",
      {
        number: 348,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "fa68a827c0255357",
      },
    ],
    [
      "neon-rain",
      {
        number: 352,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "e68398bda38bdc23",
      },
    ],
    [
      "deep-space-drift",
      {
        number: 356,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "274a5b633ae76551",
      },
    ],
    [
      "creature-feature",
      {
        number: 360,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "a7d962131d8714e9",
      },
    ],
    [
      "end-times",
      {
        number: 364,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "92f645daa937569e",
      },
    ],
    [
      "haunted-house",
      {
        number: 368,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "6521372852a17e6c",
      },
    ],
    [
      "twist-ending",
      {
        number: 372,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "0a82f4009974d6a9",
      },
    ],
    [
      "gallows-humor",
      {
        number: 376,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "6cec4b3708fa2612",
      },
    ],
    [
      "tokyo-after-school",
      {
        number: 404,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "854e850ec593f6b2",
      },
    ],
    [
      "giant-robot-hour",
      {
        number: 408,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "c703bbe3a30849d4",
      },
    ],
    [
      "power-level",
      {
        number: 412,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "370024f0480fb11d",
      },
    ],
    [
      "tea-time",
      {
        number: 416,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "e62fbaf704268314",
      },
    ],
    [
      "whodunit-isles",
      {
        number: 420,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "aea5353a866595db",
      },
    ],
    [
      "continental-drift",
      {
        number: 424,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "302217b5d98032d0",
      },
    ],
    [
      "seoul-sundays",
      {
        number: 428,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "10f005d64c207c89",
      },
    ],
    [
      "masala-hour",
      {
        number: 432,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "e74afe62b86825c7",
      },
    ],
    [
      "telenovela-tonight",
      {
        number: 436,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "90a75f9375db394a",
      },
    ],
    [
      "cherry-blossom-hour",
      {
        number: 440,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "499ea75ad7c71001",
      },
    ],
    [
      "after-hours",
      {
        number: 504,
        band: "premium",
        optIn: true,
        maxRating: null,
        fingerprint: "ac19a860a9eefabf",
      },
    ],
    [
      "graveyard-shift",
      {
        number: 508,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "bb8c860383d7dd8e",
      },
    ],
    [
      "one-season-only",
      {
        number: 512,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "0fb449113e571ecd",
      },
    ],
    [
      "cartoons-after-dark",
      {
        number: 516,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "9034d365bb003622",
      },
    ],
    [
      "family-business",
      {
        number: 520,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "442aa5643ff0cb73",
      },
    ],
    [
      "anthology-hour",
      {
        number: 524,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "f355552743bc77fc",
      },
    ],
    [
      "satire-desk",
      {
        number: 528,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "e1f3778295f19ff9",
      },
    ],
    [
      "directors-chair",
      {
        number: 532,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "ea405d8cbab3a8f7",
      },
    ],
  ]),
  leftovers: new Map([
    ["kids-odds-and-ends", { number: 99, maxRating: "PG" }],
    ["odds-and-ends", { number: 199, maxRating: null }],
  ]),
};

/**
 * Every frozen catalog manifest, oldest first. Raising `StarterCatalog.VERSION` means adding a manifest for the new
 * version here (`catalogManifest.test.ts` fails until it is added); earlier ones are never edited or removed.
 */
export const CATALOG_MANIFESTS: readonly CatalogManifest[] = [
  CATALOG_MANIFEST_V1,
  CATALOG_MANIFEST_V2,
  CATALOG_MANIFEST_V3,
  CATALOG_MANIFEST_V4,
  CATALOG_MANIFEST_V5,
  CATALOG_MANIFEST_V6,
  CATALOG_MANIFEST_V7,
  CATALOG_MANIFEST_V8,
  CATALOG_MANIFEST_V9,
  CATALOG_MANIFEST_V10,
  CATALOG_MANIFEST_V11,
  CATALOG_MANIFEST_V12,
  CATALOG_MANIFEST_V13,
  CATALOG_MANIFEST_V14,
  CATALOG_MANIFEST_V15,
  CATALOG_MANIFEST_V16,
  CATALOG_MANIFEST_V17,
  CATALOG_MANIFEST_V18,
  CATALOG_MANIFEST_V19,
  CATALOG_MANIFEST_V20,
  CATALOG_MANIFEST_V21,
  CATALOG_MANIFEST_V22,
  CATALOG_MANIFEST_V23,
  CATALOG_MANIFEST_V24,
  CATALOG_MANIFEST_V25,
  CATALOG_MANIFEST_V26,
  CATALOG_MANIFEST_V27,
  CATALOG_MANIFEST_V28,
  CATALOG_MANIFEST_V29,
  CATALOG_MANIFEST_V30,
  CATALOG_MANIFEST_V31,
  CATALOG_MANIFEST_V32,
  CATALOG_MANIFEST_V33,
  CATALOG_MANIFEST_V34,
];
