// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CatalogManifest } from "./catalogManifest";

/**
 * The starter catalog as it shipped at version 32 (Docs & Dusters airs the biography tag as well as the Documentary
 * genre, and Continental Drift drops Wild Bunch and Constantin Film, #1013). Never edit it: a key or number that
 * shipped here is kept or retired, and any change to what a recipe airs or needs needs a newer catalog version (see
 * `CatalogManifestTest`). Against `CATALOG_MANIFEST_V31` only `docs-and-dusters` and `continental-drift` have a new
 * fingerprint. It needs no new rules format or hold version.
 */
export const CATALOG_MANIFEST_V32: CatalogManifest = {
  version: 32,
  recipes: new Map([
    [
      "little-farm",
      {
        number: 2,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y",
        fingerprint: "aab1bdc14afcce34",
      },
    ],
    [
      "sing-along-station",
      {
        number: 4,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "6ddd09e00b1dd6d3",
      },
    ],
    [
      "saturday-morning",
      {
        number: 6,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "76676910565b1bb5",
      },
    ],
    [
      "backyard-fort",
      {
        number: 8,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "3b0f716307521225",
      },
    ],
    [
      "critter-channel",
      {
        number: 10,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "7781914a3fa5b154",
      },
    ],
    [
      "robot-factory",
      {
        number: 12,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "93cde85c94e620b6",
      },
    ],
    [
      "hey-science",
      {
        number: 14,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "9e4d870482fe8e7e",
      },
    ],
    [
      "pocket-heroes",
      {
        number: 16,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "1a2b99313a68ee78",
      },
    ],
    [
      "flipbook",
      {
        number: 18,
        band: "kids",
        optIn: false,
        maxRating: "G",
        fingerprint: "9a25e1bf5458fd87",
      },
    ],
    [
      "snowglobe",
      {
        number: 20,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "316a127b1a45f58c",
      },
    ],
    [
      "giggle-garage",
      {
        number: 22,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "5b0344b17c7a500c",
      },
    ],
    [
      "wheels-and-whistles",
      {
        number: 24,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y",
        fingerprint: "0a1f70e45b2c03b6",
      },
    ],
    [
      "small-sleuths",
      {
        number: 26,
        band: "kids",
        optIn: false,
        maxRating: "TV-Y7",
        fingerprint: "7b43d09c597f3acc",
      },
    ],
    [
      "once-upon",
      {
        number: 36,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "52f4729a9d08da72",
      },
    ],
    [
      "rainy-day-matinee",
      {
        number: 39,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "5117c407393c2455",
      },
    ],
    [
      "little-spirits",
      {
        number: 42,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "98e0065f16a3c1bf",
      },
    ],
    [
      "spooky-sleepover",
      {
        number: 45,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "9748209653e2c071",
      },
    ],
    [
      "popcorn-matinee",
      {
        number: 48,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "e1c58e36aa76ad96",
      },
    ],
    [
      "big-screen-toons",
      {
        number: 51,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "ac0d0348257ab2c8",
      },
    ],
    [
      "ink-and-paint",
      {
        number: 54,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "891e4ba641de8062",
      },
    ],
    [
      "starship-sunday",
      {
        number: 57,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "e6f886bbe95dc09d",
      },
    ],
    [
      "prime-time-pals",
      {
        number: 60,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "f9bae50baffd7270",
      },
    ],
    [
      "fireside",
      {
        number: 63,
        band: "family",
        optIn: false,
        maxRating: "PG",
        fingerprint: "5015e91c121f2710",
      },
    ],
    [
      "homeroom",
      {
        number: 70,
        band: "teen",
        optIn: false,
        maxRating: "TV-14",
        fingerprint: "442da8c4ff4a6e2f",
      },
    ],
    [
      "mask-and-mantle",
      {
        number: 73,
        band: "teen",
        optIn: false,
        maxRating: "TV-14",
        fingerprint: "b2bb7ead0798e7b8",
      },
    ],
    [
      "level-up",
      {
        number: 76,
        band: "teen",
        optIn: false,
        maxRating: "TV-14",
        fingerprint: "5bf1d67bd5df6045",
      },
    ],
    [
      "popcorn-epic",
      {
        number: 79,
        band: "teen",
        optIn: false,
        maxRating: "TV-14",
        fingerprint: "3fbb13a9c0783e71",
      },
    ],
    [
      "nervous-laughter",
      {
        number: 82,
        band: "teen",
        optIn: false,
        maxRating: "TV-14",
        fingerprint: "c2aaba249b407c28",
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
        fingerprint: "3ccaa5fb2f87d25e",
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
        fingerprint: "5034337f26fe363d",
      },
    ],
    [
      "couch-talk",
      {
        number: 146,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "df7acb770774dc06",
      },
    ],
    [
      "matinee-tears",
      {
        number: 150,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "3033c6d47ae24a97",
      },
    ],
    [
      "sideline",
      {
        number: 154,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "f47d09d42422b7e3",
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
        fingerprint: "02d431e8ae7cd65e",
      },
    ],
    [
      "simmer",
      {
        number: 170,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "df8e5c3e185ceb0e",
      },
    ],
    [
      "fixer-hour",
      {
        number: 174,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "d9212305305eb6e8",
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
        number: 900,
        band: "seasonal",
        optIn: false,
        maxRating: null,
        fingerprint: "f0ba0a6866986071",
      },
    ],
    [
      "curtain-call",
      {
        number: 186,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "184cfd746f1cd50c",
      },
    ],
    [
      "satire-desk",
      {
        number: 190,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "22eadf8c7d2f6665",
      },
    ],
    [
      "wild-hours",
      {
        number: 192,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "949923ab24259587",
      },
    ],
    [
      "couch-premiere",
      {
        number: 194,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "aee6c8e52a6684e9",
      },
    ],
    [
      "short-stack",
      {
        number: 198,
        band: "general",
        optIn: false,
        maxRating: null,
        fingerprint: "1bbcc96f32ae04d7",
      },
    ],
    [
      "prestige",
      {
        number: 204,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "7b6a11fc73203943",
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
      "wrong-side",
      {
        number: 210,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "15346a4aa28eb0fb",
      },
    ],
    [
      "order-in-the-court",
      {
        number: 212,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "d0a098aa365098f6",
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
        fingerprint: "4338050c47a00e2b",
      },
    ],
    [
      "dead-drop",
      {
        number: 224,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "32fbb20487e718a3",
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
        fingerprint: "06b37adf03ec8bca",
      },
    ],
    [
      "docs-and-dusters",
      {
        number: 236,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "1f813cf419d33d78",
      },
    ],
    [
      "front-lines",
      {
        number: 240,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "457fd6986a98f84a",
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
        fingerprint: "25d05e191a8ea5bc",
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
        fingerprint: "88ee479256d75188",
      },
    ],
    [
      "disaster-zone",
      {
        number: 264,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "ff70702e38e0914e",
      },
    ],
    [
      "smoke-filled-room",
      {
        number: 272,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "e1752de97d8eccf2",
      },
    ],
    [
      "out-and-about",
      {
        number: 284,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "9efba457ac2b585f",
      },
    ],
    [
      "banners-and-battlements",
      {
        number: 276,
        band: "drama",
        optIn: false,
        maxRating: null,
        fingerprint: "fdaf5462a18ed019",
      },
    ],
    [
      "starport",
      {
        number: 304,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "0178128a01775919",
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
        fingerprint: "a6b3b84ca30797fa",
      },
    ],
    [
      "drive-in-double",
      {
        number: 324,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "6084c590f5292156",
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
        number: 910,
        band: "seasonal",
        optIn: false,
        maxRating: null,
        fingerprint: "bc0b7e4cffd94841",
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
        fingerprint: "7ed0f73a0557ee0a",
      },
    ],
    [
      "deep-space-drift",
      {
        number: 356,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "baeef3777c474668",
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
        fingerprint: "2158c09924c30f7f",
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
      "festival-circuit",
      {
        number: 380,
        band: "genre",
        optIn: false,
        maxRating: null,
        fingerprint: "177cf7c684760fd5",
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
        fingerprint: "8edfa81efe5935f2",
      },
    ],
    [
      "continental-drift",
      {
        number: 424,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "f1c0b9733160d138",
      },
    ],
    [
      "seoul-sundays",
      {
        number: 428,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "cba5c1e74a4e53b4",
      },
    ],
    [
      "masala-hour",
      {
        number: 432,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "0f493e870df1a738",
      },
    ],
    [
      "telenovela-tonight",
      {
        number: 436,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "bb68ca536d2743a6",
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
      "fjord-and-fog",
      {
        number: 444,
        band: "world",
        optIn: false,
        maxRating: null,
        fingerprint: "08d3cee3fcc775e4",
      },
    ],
    [
      "after-hours",
      {
        number: 504,
        band: "premium",
        optIn: true,
        maxRating: null,
        fingerprint: "99573fdd4c69b6e6",
      },
    ],
    [
      "one-season-only",
      {
        number: 512,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "5c5de7e62143161a",
      },
    ],
    [
      "cartoons-after-dark",
      {
        number: 516,
        band: "premium",
        optIn: false,
        maxRating: null,
        fingerprint: "57aab28d21d8551b",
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
  ]),
  leftovers: new Map([
    ["kids-odds-and-ends", { number: 33, maxRating: "PG" }],
    ["family-odds-and-ends", { number: 66, maxRating: "PG" }],
    ["teen-odds-and-ends", { number: 99, maxRating: "TV-14" }],
    ["odds-and-ends", { number: 199, maxRating: null }],
  ]),
};
