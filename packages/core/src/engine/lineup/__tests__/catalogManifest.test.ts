// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { KIDS_GENRES } from "../../kidHold";
import { NO_EXTRAS, type Filters, type Source } from "../../../rules/types";
import {
  CATALOG_V2_LEFTOVERS,
  CATALOG_V2_RECIPES,
} from "../../../testing/catalogV2Recipes";
import {
  copyRecipe,
  recipeOf,
  testCatalog,
  type TestCatalogOptions,
} from "../../../testing/catalogFixtures";
import {
  CATALOG_MANIFEST_V1,
  CATALOG_MANIFESTS,
} from "../../../testing/catalogManifestV1";
import { CATALOG_MANIFEST_V2 } from "../../../testing/catalogManifestV2";
import { CATALOG_MANIFEST_V3 } from "../../../testing/catalogManifestV3";
import { CATALOG_MANIFEST_V4 } from "../../../testing/catalogManifestV4";
import { CATALOG_MANIFEST_V5 } from "../../../testing/catalogManifestV5";
import { CATALOG_MANIFEST_V6 } from "../../../testing/catalogManifestV6";
import { CATALOG_MANIFEST_V7 } from "../../../testing/catalogManifestV7";
import { CATALOG_MANIFEST_V8 } from "../../../testing/catalogManifestV8";
import { CATALOG_MANIFEST_V9 } from "../../../testing/catalogManifestV9";
import { CATALOG_MANIFEST_V10 } from "../../../testing/catalogManifestV10";
import { CATALOG_MANIFEST_V11 } from "../../../testing/catalogManifestV11";
import { CATALOG_MANIFEST_V12 } from "../../../testing/catalogManifestV12";
import { CATALOG_MANIFEST_V13 } from "../../../testing/catalogManifestV13";
import { CATALOG_MANIFEST_V14 } from "../../../testing/catalogManifestV14";
import { CATALOG_MANIFEST_V15 } from "../../../testing/catalogManifestV15";
import { CATALOG_MANIFEST_V16 } from "../../../testing/catalogManifestV16";
import { CATALOG_MANIFEST_V17 } from "../../../testing/catalogManifestV17";
import { CATALOG_MANIFEST_V18 } from "../../../testing/catalogManifestV18";
import { CATALOG_MANIFEST_V19 } from "../../../testing/catalogManifestV19";
import { CATALOG_MANIFEST_V20 } from "../../../testing/catalogManifestV20";
import { CATALOG_MANIFEST_V21 } from "../../../testing/catalogManifestV21";
import { CATALOG_MANIFEST_V22 } from "../../../testing/catalogManifestV22";
import { CATALOG_MANIFEST_V23 } from "../../../testing/catalogManifestV23";
import { CATALOG_MANIFEST_V24 } from "../../../testing/catalogManifestV24";
import { CATALOG_MANIFEST_V25 } from "../../../testing/catalogManifestV25";
import { CATALOG_MANIFEST_V26 } from "../../../testing/catalogManifestV26";
import { CATALOG_MANIFEST_V27 } from "../../../testing/catalogManifestV27";
import { CATALOG_MANIFEST_V28 } from "../../../testing/catalogManifestV28";
import { CATALOG_MANIFEST_V29 } from "../../../testing/catalogManifestV29";
import { CATALOG_MANIFEST_V30 } from "../../../testing/catalogManifestV30";
import { CATALOG_MANIFEST_V31 } from "../../../testing/catalogManifestV31";
import { CATALOG_MANIFEST_V32 } from "../../../testing/catalogManifestV32";
import { CATALOG_MANIFEST_V33 } from "../../../testing/catalogManifestV33";
import { CATALOG_MANIFEST_V34 } from "../../../testing/catalogManifestV34";
import {
  NUMBERS_WAIVED_AT_8,
  NUMBERS_WAIVED_AT_12,
  NUMBERS_WAIVED_AT_13,
  fingerprintOf,
  manifestProblems,
} from "../../../testing/catalogManifest";
import {
  BAND_NUMBERS,
  type LeftoversRecipe,
  type Recipe,
  type StarterCatalogView,
} from "../recipe";
import { inRange } from "../lineupDefaults";
import { StarterCatalog } from "../starterCatalog";
import { exactMatcher, type Anchor } from "../theme";

// Ported from CatalogManifestTest.kt: the shipped catalog keeps the promises frozen in every manifest of
// CATALOG_MANIFESTS.

const shipped: readonly Recipe[] = StarterCatalog.recipes;
const first = shipped[0];

// A plain recipe (catalog 2's first): one whose hints and ordering a test may change, which a themed one refuses.
const plainFirst = CATALOG_V2_RECIPES[0];

const moviesOnly: Filters = {
  genres: null,
  yearFrom: null,
  yearTo: null,
  minRuntimeMinutes: null,
  maxRuntimeMinutes: null,
  kind: "movie",
  extras: NO_EXTRAS,
  yearsExtras: NO_EXTRAS,
  runtimeExtras: NO_EXTRAS,
  tags: null,
  studios: null,
  notGenres: null,
  episodeMinRuntimeMinutes: null,
  episodeMaxRuntimeMinutes: null,
  movieMinRuntimeMinutes: null,
  movieMaxRuntimeMinutes: null,
  episodeRuntimeExtras: NO_EXTRAS,
  movieRuntimeExtras: NO_EXTRAS,
};

const boxSet: Anchor = {
  kind: "collection",
  match: exactMatcher("Box Set 1"),
};

function catalog(
  recipes: readonly Recipe[] = shipped,
  options: Partial<TestCatalogOptions> = {},
): StarterCatalogView {
  return testCatalog(recipes, {
    version: 32,
    leftovers: StarterCatalog.leftovers,
    ...options,
  });
}

function withFirst(change: (r: Recipe) => Recipe): Recipe[] {
  return shipped.map((r) => (r === first ? change(r) : r));
}

function problems(view: StarterCatalogView): string[] {
  return manifestProblems(view, CATALOG_MANIFEST_V32);
}

function keysOf(manifest: {
  recipes: ReadonlyMap<string, { maxRating: string | null }>;
  leftovers: ReadonlyMap<string, { maxRating: string | null }>;
}): string[] {
  return [
    ...[...manifest.recipes]
      .filter(([, v]) => v.maxRating !== null)
      .map(([k]) => k),
    ...[...manifest.leftovers]
      .filter(([, v]) => v.maxRating !== null)
      .map(([k]) => k),
  ];
}

describe("CatalogManifest", () => {
  it("theShippedCatalogKeepsEveryManifest", () => {
    for (const manifest of CATALOG_MANIFESTS) {
      expect(manifestProblems(StarterCatalog, manifest)).toEqual([]);
    }
    const versions = CATALOG_MANIFESTS.map((m) => m.version);
    expect(versions).toEqual([...new Set(versions)].sort((a, b) => a - b));
    expect(CATALOG_MANIFESTS[CATALOG_MANIFESTS.length - 1].version).toBe(
      StarterCatalog.VERSION,
    );
    expect(StarterCatalog.recipes.length).toBe(
      CATALOG_MANIFEST_V32.recipes.size,
    );
    expect(CATALOG_MANIFEST_V1.version).toBe(1);
    expect(CATALOG_MANIFEST_V2.version).toBe(2);
    expect(CATALOG_MANIFEST_V3.version).toBe(3);
    expect(CATALOG_MANIFEST_V4.version).toBe(4);
    expect(CATALOG_MANIFEST_V5.version).toBe(5);
    expect(CATALOG_MANIFEST_V6.version).toBe(6);
    expect(CATALOG_MANIFEST_V7.version).toBe(7);
    expect(CATALOG_MANIFEST_V8.version).toBe(8);
    expect(CATALOG_MANIFEST_V9.version).toBe(9);
    expect(CATALOG_MANIFEST_V10.version).toBe(10);
    expect(CATALOG_MANIFEST_V11.version).toBe(11);
    expect(CATALOG_MANIFEST_V12.version).toBe(12);
    expect(CATALOG_MANIFEST_V13.version).toBe(13);
    expect(CATALOG_MANIFEST_V14.version).toBe(14);
    expect(CATALOG_MANIFEST_V15.version).toBe(15);
    expect(CATALOG_MANIFEST_V16.version).toBe(16);
    expect(CATALOG_MANIFEST_V17.version).toBe(17);
    expect(CATALOG_MANIFEST_V18.version).toBe(18);
    expect(CATALOG_MANIFEST_V19.version).toBe(19);
    expect(CATALOG_MANIFEST_V20.version).toBe(20);
    expect(CATALOG_MANIFEST_V21.version).toBe(21);
    expect(CATALOG_MANIFEST_V22.version).toBe(22);
    expect(CATALOG_MANIFEST_V23.version).toBe(23);
    expect(CATALOG_MANIFEST_V24.version).toBe(24);
    expect(CATALOG_MANIFEST_V25.version).toBe(25);
    expect(CATALOG_MANIFEST_V26.version).toBe(26);
    expect(CATALOG_MANIFEST_V27.version).toBe(27);
    expect(CATALOG_MANIFEST_V28.version).toBe(28);
    expect(CATALOG_MANIFEST_V29.version).toBe(29);
    expect(CATALOG_MANIFEST_V30.version).toBe(30);
    expect(CATALOG_MANIFEST_V31.version).toBe(31);
    expect(CATALOG_MANIFEST_V32.version).toBe(32);
    expect(CATALOG_MANIFEST_V33.version).toBe(33);
    expect(CATALOG_MANIFEST_V34.version).toBe(34);
  });

  // Catalog 4 (the spread day end) changed no recipe and no leftovers: the bump only moves starters to format 5.
  it("versionFourIsVersionThreeEntryForEntry", () => {
    expect(CATALOG_MANIFEST_V3.recipes).toEqual(CATALOG_MANIFEST_V4.recipes);
    expect(CATALOG_MANIFEST_V3.leftovers).toEqual(
      CATALOG_MANIFEST_V4.leftovers,
    );
  });

  // Catalog 5 (#786, the catalog gaps) keeps every key, number, band, opt-in flag and ceiling and the leftovers. It
  // changes what exactly the recipes named below air or need: Cartoons After Dark (the Animation genre, not Family),
  // Laugh Track (its narrower notGenres) and the single lanes of a niche theme (a lower qualifying bar).
  it("versionFiveChangesOnlyTheRecipesTheCatalogGapsNames", () => {
    expect(new Set(CATALOG_MANIFEST_V5.recipes.keys())).toEqual(
      new Set(CATALOG_MANIFEST_V4.recipes.keys()),
    );
    expect(CATALOG_MANIFEST_V5.leftovers).toEqual(
      CATALOG_MANIFEST_V4.leftovers,
    );
    for (const [key, old] of CATALOG_MANIFEST_V4.recipes) {
      const now = CATALOG_MANIFEST_V5.recipes.get(key);
      expect({ key, number: now?.number, band: now?.band }).toEqual({
        key,
        number: old.number,
        band: old.band,
      });
      expect({ key, optIn: now?.optIn, maxRating: now?.maxRating }).toEqual({
        key,
        optIn: old.optIn,
        maxRating: old.maxRating,
      });
    }
    const changed = [...CATALOG_MANIFEST_V4.recipes.keys()].filter(
      (key) =>
        CATALOG_MANIFEST_V4.recipes.get(key)?.fingerprint !==
        CATALOG_MANIFEST_V5.recipes.get(key)?.fingerprint,
    );
    const named = [
      "cartoons-after-dark",
      "laugh-track",
      ...StarterCatalog.recipes
        .filter((r) => r.qualifyingBar === "niche")
        .map((r) => r.key)
        // Short Stack (catalog 26) is new since version 5.
        .filter((key) => CATALOG_MANIFEST_V4.recipes.has(key)),
    ];
    expect(new Set(changed)).toEqual(new Set(named));
  });

  // The bar joins the fingerprint only when it is not the standard one, so every earlier manifest still holds.
  it("theQualifyingBarIsInTheFingerprintOnlyWhenItIsNotTheStandardOne", () => {
    const grownUp = CATALOG_V2_RECIPES.find((r) => r.maxRating === null);
    if (grownUp === undefined) throw new Error("no grown-up recipe");
    const standard = fingerprintOf(grownUp);
    expect(
      fingerprintOf(copyRecipe(grownUp, { qualifyingBar: "standard" })),
    ).toBe(standard);
    expect(
      fingerprintOf(copyRecipe(grownUp, { qualifyingBar: "niche" })),
    ).not.toBe(standard);
  });

  // Catalog 8 (the young bands, #1002) changes no fingerprint but Little Spirits': every recipe of catalog 7 airs what it
  // aired. It moves the 17 recipes and the leftovers recipe of NUMBERS_WAIVED_AT_8 (the owner's pre-release waiver of the
  // never-reuse rule), and adds nine recipes and two leftovers recipes; nothing else.
  it("versionEightMovesOnlyTheWaivedNumbersAndAddsTheNewChannels", () => {
    const before = CATALOG_MANIFEST_V7.recipes;
    const after = CATALOG_MANIFEST_V8.recipes;
    const added = [...after.keys()].filter((k) => !before.has(k));
    expect(new Set(added)).toEqual(NEW_AT_8);
    expect(new Set([...after.keys()].filter((k) => before.has(k)))).toEqual(
      new Set(before.keys()),
    );
    for (const [key, old] of before) {
      const now = after.get(key);
      // Little Spirits is the one recipe that changes: it is anime-only, as Family is not the Kids band.
      expect({ key, same: old.fingerprint === now?.fingerprint }).toEqual({
        key,
        same: key !== "little-spirits",
      });
      expect({ key, optIn: now?.optIn, maxRating: now?.maxRating }).toEqual({
        key,
        optIn: old.optIn,
        maxRating: old.maxRating,
      });
      expect({ key, number: now?.number }).toEqual({
        key,
        number: NUMBERS_WAIVED_AT_8.get(key) ?? old.number,
      });
    }
    // Lights Out keeps its number (44) but is in the Family band by it; it is still a kids-only recipe.
    const movedToFamily = new Set(
      [...after]
        .filter(
          ([k, v]) => v.band === "family" && before.get(k)?.band === "kids",
        )
        .map(([k]) => k),
    );
    expect(movedToFamily).toEqual(
      new Set([
        "once-upon",
        "rainy-day-matinee",
        "little-spirits",
        "lights-out",
        "spooky-sleepover",
      ]),
    );
    const l7 = CATALOG_MANIFEST_V7.leftovers;
    const l8 = CATALOG_MANIFEST_V8.leftovers;
    expect(new Set([...l8.keys()].filter((k) => !l7.has(k)))).toEqual(
      new Set(["family-odds-and-ends", "teen-odds-and-ends"]),
    );
    expect(l8.get("kids-odds-and-ends")?.number).toBe(33);
    expect(l8.get("family-odds-and-ends")?.maxRating).toBe("PG");
    expect(l8.get("teen-odds-and-ends")?.maxRating).toBe("TV-14");
    expect(l8.get("odds-and-ends")?.number).toBe(199);
  });

  // The waiver is named, per key. A move of any other key, or to any other number, is still a problem at catalog 8.
  it("theWaiverCoversOnlyTheNamedKeysAtTheirNewNumbers", () => {
    for (const manifest of CATALOG_MANIFESTS.filter((m) => m.version < 8)) {
      expect({
        v: manifest.version,
        problems: manifestProblems(StarterCatalog, manifest),
      }).toEqual({ v: manifest.version, problems: [] });
      const other = shipped.map((x) =>
        x.key === "critter-channel" ? copyRecipe(x, { number: 11 }) : x,
      );
      expect(manifestProblems(catalog(other), manifest).length).toBeGreaterThan(
        0,
      );
      const grownUp = shipped.map((x) =>
        x.key === "prestige" ? copyRecipe(x, { number: 205 }) : x,
      );
      expect(
        manifestProblems(catalog(grownUp), manifest).length,
      ).toBeGreaterThan(0);
    }
    expect(NUMBERS_WAIVED_AT_8.size).toBe(18);
    const old = shipped.map((x) =>
      x.key === "critter-channel" ? copyRecipe(x, { number: 24 }) : x,
    );
    expect(
      manifestProblems(catalog(old, { version: 7 }), CATALOG_MANIFEST_V7)
        .length,
    ).toBeGreaterThan(0);
  });

  // Catalog 9 (three merges, #995) drops three recipes and keeps every other entry exactly: same number, band, opt-in
  // flag, ceiling and fingerprint. The three keys and their numbers are retired, never reused.
  it("versionNineDropsOnlyTheThreeMergedRecipesAndRetiresThem", () => {
    const merged = new Set(["lights-out", "tall-tales-club", "haunted-house"]);
    const v8 = CATALOG_MANIFEST_V8.recipes;
    const v9 = CATALOG_MANIFEST_V9.recipes;
    expect(new Set(v9.keys())).toEqual(
      new Set([...v8.keys()].filter((k) => !merged.has(k))),
    );
    for (const [key, now] of v9)
      expect({ key, now }).toEqual({ key, now: v8.get(key) });
    expect(CATALOG_MANIFEST_V9.leftovers).toEqual(
      CATALOG_MANIFEST_V8.leftovers,
    );
    for (const key of merged) {
      expect(StarterCatalog.retiredKeys.has(key)).toBe(true);
    }
    expect(new Set([...merged].map((k) => v8.get(k)?.number))).toEqual(
      new Set([44, 72, 368]),
    );
    // The survivors stay, and a retired kid key keeps its kid hold.
    for (const key of ["little-farm", "backyard-fort", "midnight-projector"]) {
      expect(StarterCatalog.recipe(key)).not.toBeNull();
    }
    expect(StarterCatalog.EVER_KID_SAFE_KEYS.has("lights-out")).toBe(true);
    expect(StarterCatalog.EVER_KID_SAFE_KEYS.has("tall-tales-club")).toBe(true);
  });

  // Catalog 10 (three cuts, #996) drops three recipes and keeps every other entry exactly. The three keys and their numbers
  // are retired, never reused; Tiny Chefs, a kid recipe, keeps its kid hold. Couch Talk is not touched.
  it("versionTenDropsOnlyTheThreeCutRecipesAndRetiresThem", () => {
    const cut = new Set(["tiny-chefs", "graveyard-shift", "directors-chair"]);
    const v9 = CATALOG_MANIFEST_V9.recipes;
    const v10 = CATALOG_MANIFEST_V10.recipes;
    expect(new Set(v10.keys())).toEqual(
      new Set([...v9.keys()].filter((k) => !cut.has(k))),
    );
    for (const [key, now] of v10)
      expect({ key, now }).toEqual({ key, now: v9.get(key) });
    expect(CATALOG_MANIFEST_V10.leftovers).toEqual(
      CATALOG_MANIFEST_V9.leftovers,
    );
    expect(StarterCatalog.retiredKeys).toEqual(
      new Set([
        "lights-out",
        "tall-tales-club",
        "haunted-house",
        "tiny-chefs",
        "graveyard-shift",
        "directors-chair",
      ]),
    );
    expect(StarterCatalog.retiredNumbers).toEqual(
      new Set([44, 72, 80, 182, 340, 368, 508, 528, 532]),
    );
    expect(new Set([...cut].map((k) => v9.get(k)?.number))).toEqual(
      new Set([80, 508, 532]),
    );
    expect(StarterCatalog.EVER_KID_SAFE_KEYS.has("tiny-chefs")).toBe(true);
    expect(StarterCatalog.recipes.some((x) => cut.has(x.key))).toBe(false);
    expect(
      StarterCatalog.recipe("couch-talk")?.sources.some(
        (x) => x.kind === "tag" && x.name === "late night",
      ),
    ).toBe(false);
  });

  // Catalog 11 (five renames, #1004) changes no manifest entry: a name and a tagline are not in it. The keys stay, so marks
  // (keyed by number and key) and every stored lineup stay valid.
  it("versionElevenChangesNoManifestEntry", () => {
    expect(CATALOG_MANIFEST_V11.recipes).toEqual(CATALOG_MANIFEST_V10.recipes);
    expect(CATALOG_MANIFEST_V11.leftovers).toEqual(
      CATALOG_MANIFEST_V10.leftovers,
    );
    const renamed: ReadonlyMap<string, string> = new Map([
      ["rabbit-ears", "Vertical Hold"],
      ["open-road", "Riding Shotgun"],
      ["silver-screen", "Golden Age Matinee"],
      ["kung-fu-theater", "Fists & Fury"],
      ["satire-desk", "Oddly Funny"],
    ]);
    for (const [key, name] of renamed) {
      expect({ key, name: StarterCatalog.recipe(key)?.name }).toEqual({
        key,
        name,
      });
    }
  });

  // Catalog 12 (the seasonal band, #592) moves the two holiday channels into 900 to 999 (named waiver, old numbers retired)
  // and gives four recipes their season; every other entry is as it was at 11.
  it("versionTwelveMovesOnlyTheTwoHolidayChannelsAndSeasonsFour", () => {
    const before = CATALOG_MANIFEST_V11.recipes;
    const after = CATALOG_MANIFEST_V12.recipes;
    expect(new Set(after.keys())).toEqual(new Set(before.keys()));
    expect(CATALOG_MANIFEST_V12.leftovers).toEqual(
      CATALOG_MANIFEST_V11.leftovers,
    );
    // The season of the recipes of the manifest at 12 only: Fireside (catalog 31) is a seasonal recipe too, but new since then.
    const seasonal = new Set([
      "snowglobe",
      "spooky-sleepover",
      "always-december",
      "jack-o-lantern-lounge",
    ]);
    for (const [key, old] of before) {
      const now = after.get(key);
      if (now === undefined) throw new Error(key);
      expect({ key, changed: old.fingerprint !== now.fingerprint }).toEqual({
        key,
        changed: seasonal.has(key),
      });
      expect(now.optIn).toBe(old.optIn);
      expect(now.maxRating).toBe(old.maxRating);
      expect({ key, number: now.number }).toEqual({
        key,
        number: NUMBERS_WAIVED_AT_12.get(key) ?? old.number,
      });
    }
    expect(
      new Set(
        StarterCatalog.recipes
          .filter((r) => r.season !== null)
          .map((r) => r.key),
      ),
    ).toEqual(new Set([...seasonal, "fireside"])); // catalog 31 (#1186) adds a third Christmas channel
    expect(new Set(NUMBERS_WAIVED_AT_12.keys())).toEqual(
      new Set(["always-december", "jack-o-lantern-lounge"]),
    );
    expect(StarterCatalog.retiredNumbers.has(182)).toBe(true);
    expect(StarterCatalog.retiredNumbers.has(340)).toBe(true);
    expect(
      StarterCatalog.recipes.some((r) => r.number === 182 || r.number === 340),
    ).toBe(false);
    expect(after.get("always-december")?.band).toBe("seasonal");
    expect(after.get("jack-o-lantern-lounge")?.band).toBe("seasonal");
    // The waiver is per key and per number: another number, or another key, is still a problem.
    const other = shipped.map((r) =>
      r.key === "always-december" ? copyRecipe(r, { number: 901 }) : r,
    );
    expect(
      manifestProblems(catalog(other), CATALOG_MANIFEST_V11).length,
    ).toBeGreaterThan(0);
    const outside = shipped.map((r) =>
      r.key === "prestige" ? copyRecipe(r, { number: 205 }) : r,
    );
    expect(
      manifestProblems(catalog(outside), CATALOG_MANIFEST_V11).length,
    ).toBeGreaterThan(0);
    expect(manifestProblems(StarterCatalog, CATALOG_MANIFEST_V11)).toEqual([]);
  });

  // Catalog 13 (#1000) moves Oddly Funny from Premium 528 to General 190 (named waiver, old number retired); every other
  // entry, and every fingerprint, is as it was at 12.
  it("versionThirteenMovesOnlyOddlyFunny", () => {
    const before = CATALOG_MANIFEST_V12.recipes;
    const after = CATALOG_MANIFEST_V13.recipes;
    expect(new Set(after.keys())).toEqual(new Set(before.keys()));
    expect(CATALOG_MANIFEST_V13.leftovers).toEqual(
      CATALOG_MANIFEST_V12.leftovers,
    );
    for (const [key, old] of before) {
      const now = after.get(key);
      if (now === undefined) throw new Error(key);
      expect(now.fingerprint).toBe(old.fingerprint);
      expect({ key, number: now.number }).toEqual({
        key,
        number: NUMBERS_WAIVED_AT_13.get(key) ?? old.number,
      });
      expect({ key, moved: old.number !== now.number }).toEqual({
        key,
        moved: key === "satire-desk",
      });
    }
    expect(new Set(NUMBERS_WAIVED_AT_13.keys())).toEqual(
      new Set(["satire-desk"]),
    );
    expect(after.get("satire-desk")?.band).toBe("general");
    expect(StarterCatalog.recipe("satire-desk")?.number).toBe(190);
    expect(StarterCatalog.retiredNumbers.has(528)).toBe(true);
    expect(StarterCatalog.recipes.some((x) => x.number === 528)).toBe(false);
    // The waiver is per key and per number: another number, or another key, is still a problem.
    const other = shipped.map((x) =>
      x.key === "satire-desk" ? copyRecipe(x, { number: 191 }) : x,
    );
    expect(
      manifestProblems(catalog(other), CATALOG_MANIFEST_V12).length,
    ).toBeGreaterThan(0);
    const outside = shipped.map((x) =>
      x.key === "prestige" ? copyRecipe(x, { number: 205 }) : x,
    );
    expect(
      manifestProblems(catalog(outside), CATALOG_MANIFEST_V12).length,
    ).toBeGreaterThan(0);
    for (const manifest of CATALOG_MANIFESTS.filter((m) => m.version < 13)) {
      expect({
        v: manifest.version,
        problems: manifestProblems(StarterCatalog, manifest),
      }).toEqual({ v: manifest.version, problems: [] });
    }
  });

  // Catalog 14 (#1078) changes only After Hours' fingerprint (its new explicit genres and tags); every key, number, band, opt-in
  // flag, ceiling and leftovers entry, and every other fingerprint, is as it was at 13.
  it("versionFourteenChangesOnlyAfterHours", () => {
    const before = CATALOG_MANIFEST_V13.recipes;
    const after = CATALOG_MANIFEST_V14.recipes;
    expect(new Set(after.keys())).toEqual(new Set(before.keys()));
    expect(CATALOG_MANIFEST_V14.leftovers).toEqual(
      CATALOG_MANIFEST_V13.leftovers,
    );
    for (const [key, old] of before) {
      const now = after.get(key) as { fingerprint: string };
      expect({ key, rest: { ...old, fingerprint: "" } }).toEqual({
        key,
        rest: { ...now, fingerprint: "" },
      });
      expect({ key, changed: old.fingerprint !== now.fingerprint }).toEqual({
        key,
        changed: key === "after-hours",
      });
    }
    const named = StarterCatalog.recipe("after-hours")?.sources ?? [];
    const has = (kind: string, name: string) =>
      named.some((x) => x.kind === kind && "name" in x && x.name === name);
    for (const genre of ["Hentai", "Porn", "Pornography", "Sexploitation"]) {
      expect({ genre, in: has("genre", genre) }).toEqual({ genre, in: true });
    }
    for (const tag of [
      "hentai",
      "pornography",
      "porn",
      "softcore",
      "sexploitation",
      "erotic movie",
    ]) {
      expect({ tag, in: has("tag", tag) }).toEqual({ tag, in: true });
    }
    for (const manifest of CATALOG_MANIFESTS.filter((m) => m.version < 14)) {
      expect(manifestProblems(StarterCatalog, manifest)).toEqual([]);
    }
  });

  // Catalogs 15 to 20, each against the one before: exactly the recipes named change their fingerprint, nothing else about any
  // recipe (number, band, opt-in, ceiling) moves, no key is added or dropped, and the leftovers keep their numbers and ceilings.
  it("versionsFifteenToTwentyChangeOnlyTheNamedFingerprints", () => {
    const steps: readonly (readonly [number, readonly string[]])[] = [
      [15, []],
      [16, ["rainy-day-matinee"]],
      [17, ["cartoons-after-dark"]],
      [18, ["little-spirits"]],
      [19, ["the-cheap-seats", "deep-space-drift"]],
      [20, ["prestige"]],
    ];
    const byVersion = new Map(CATALOG_MANIFESTS.map((m) => [m.version, m]));
    for (const [version, changed] of steps) {
      const before = byVersion.get(version - 1)!;
      const after = byVersion.get(version)!;
      expect(new Set(after.recipes.keys())).toEqual(
        new Set(before.recipes.keys()),
      );
      expect(after.leftovers).toEqual(before.leftovers);
      const moved = [...before.recipes]
        .filter(
          ([k, old]) => old.fingerprint !== after.recipes.get(k)?.fingerprint,
        )
        .map(([k]) => k);
      expect({ version, moved }).toEqual({ version, moved: [...changed] });
      for (const [k, old] of before.recipes) {
        const now = after.recipes.get(k)!;
        expect({ version, k, rest: { ...old, fingerprint: "" } }).toEqual({
          version,
          k,
          rest: { ...now, fingerprint: "" },
        });
      }
    }
  });

  // Catalogs 21 to 32, each against the one before: exactly the recipes named are added, exactly the named fingerprints change, no
  // key is dropped, no number, band or opt-in moves, a ceiling changes only where named, and the leftovers are as they were.
  it("versionsTwentyOneToThirtyTwoAddAndChangeOnlyTheNamedRecipes", () => {
    const steps: readonly (readonly [
      number,
      readonly string[],
      readonly string[],
    ])[] = [
      [21, ["couch-premiere"], []],
      [22, ["banners-and-battlements"], []],
      [23, ["ink-and-paint"], []],
      [24, ["wrong-side"], []],
      [25, ["smoke-filled-room"], []],
      [26, ["short-stack"], []],
      [27, ["out-and-about"], []],
      [28, ["festival-circuit"], []],
      [29, ["wild-hours"], []],
      [30, ["fjord-and-fog"], []],
      [31, ["fireside"], ["snowglobe", "always-december"]],
      [32, [], ["docs-and-dusters", "continental-drift"]],
    ];
    const byVersion = new Map(CATALOG_MANIFESTS.map((m) => [m.version, m]));
    for (const [version, added, changed] of steps) {
      const before = byVersion.get(version - 1)!;
      const after = byVersion.get(version)!;
      expect({
        version,
        added: [...after.recipes.keys()].filter((k) => !before.recipes.has(k)),
      }).toEqual({ version, added: [...added] });
      expect(
        [...before.recipes.keys()].every((k) => after.recipes.has(k)),
      ).toBe(true);
      expect(after.leftovers).toEqual(before.leftovers);
      const moved = [...before.recipes]
        .filter(
          ([k, old]) => old.fingerprint !== after.recipes.get(k)?.fingerprint,
        )
        .map(([k]) => k);
      expect({ version, moved }).toEqual({ version, moved: [...changed] });
      for (const [k, old] of before.recipes) {
        const now = after.recipes.get(k)!;
        const ceiling =
          version === 31 && k === "snowglobe" ? "TV-Y7" : old.maxRating;
        expect({
          version,
          k,
          number: now.number,
          band: now.band,
          optIn: now.optIn,
          maxRating: now.maxRating,
        }).toEqual({
          version,
          k,
          number: old.number,
          band: old.band,
          optIn: old.optIn,
          maxRating: ceiling,
        });
      }
    }
  });

  // The recipes new since 20 sit where Fire puts them (number and band), and the young ones carry their band's ceiling.
  it("theNewRecipesSitWhereTheReferencePutsThem", () => {
    const where = new Map<string, readonly [number, string, string | null]>([
      ["couch-premiere", [194, "general", null]],
      ["banners-and-battlements", [276, "drama", null]],
      ["ink-and-paint", [54, "family", "PG"]],
      ["wrong-side", [210, "drama", null]],
      ["smoke-filled-room", [272, "drama", null]],
      ["short-stack", [198, "general", null]],
      ["out-and-about", [284, "drama", null]],
      ["festival-circuit", [380, "genre", null]],
      ["wild-hours", [192, "general", null]],
      ["fjord-and-fog", [444, "world", null]],
      ["fireside", [63, "family", "PG"]],
    ]);
    for (const [key, [number, band, rating]] of where) {
      const r = StarterCatalog.recipe(key);
      expect({
        key,
        number: r?.number,
        band: r?.band,
        rating: r?.maxRating,
        optIn: r?.optIn,
      }).toEqual({
        key,
        number,
        band,
        rating,
        optIn: false,
      });
    }
    expect(StarterCatalog.recipe("snowglobe")?.maxRating).toBe("TV-Y7");
    // Fireside is plain (no exclusions) and seasonal; Snowglobe stays kids-only and Fireside is not an ever-kid-safe key.
    expect(StarterCatalog.recipe("fireside")?.exclusions).toEqual([]);
    expect(StarterCatalog.recipe("fireside")?.season).toBe("christmas");
    expect(StarterCatalog.EVER_KID_SAFE_KEYS.has("fireside")).toBe(false);
    expect(StarterCatalog.EVER_KID_SAFE_KEYS.has("ink-and-paint")).toBe(false);
  });

  it("theSeasonIsInTheFingerprintOnlyWhenARecipeHasOne", () => {
    const grownUp = CATALOG_V2_RECIPES.find((r) => r.maxRating === null);
    if (grownUp === undefined) throw new Error("no grown-up recipe");
    const plain = fingerprintOf(grownUp);
    const christmas = fingerprintOf(
      copyRecipe(grownUp, { season: "christmas" }),
    );
    expect(christmas).not.toBe(plain);
    expect(christmas).not.toBe(
      fingerprintOf(copyRecipe(grownUp, { season: "halloween" })),
    );
  });

  // Catalog 7 (the recipe pack: #994, #997 to #999, #1000) keeps every key, number, band, opt-in flag, ceiling and the
  // leftovers, and changes no kids recipe. It changes the sources or filters of the recipes named here.
  it("versionSevenChangesOnlyTheRecipesThePackNames", () => {
    expect(new Set(CATALOG_MANIFEST_V7.recipes.keys())).toEqual(
      new Set(CATALOG_MANIFEST_V6.recipes.keys()),
    );
    expect(CATALOG_MANIFEST_V7.leftovers).toEqual(
      CATALOG_MANIFEST_V6.leftovers,
    );
    const before = CATALOG_MANIFEST_V6.recipes;
    const after = CATALOG_MANIFEST_V7.recipes;
    for (const [key, old] of before) {
      const now = after.get(key);
      expect({
        key,
        number: now?.number,
        band: now?.band,
        optIn: now?.optIn,
        maxRating: now?.maxRating,
      }).toEqual({
        key,
        number: old.number,
        band: old.band,
        optIn: old.optIn,
        maxRating: old.maxRating,
      });
    }
    const changed = [...before.keys()].filter(
      (key) => before.get(key)?.fingerprint !== after.get(key)?.fingerprint,
    );
    expect(new Set(changed)).toEqual(PACK_AT_7);
    // No kids recipe changes at 7.
    expect(changed.filter((key) => before.get(key)?.band === "kids")).toEqual(
      [],
    );
  });

  // The spellings and sources the pack adds, pinned. Each old string stays where the issue said to keep it.
  it("thePackRecipesHaveTheirNewSources", () => {
    const recipe = (key: string) => {
      const found = StarterCatalog.recipe(key);
      if (found === null) throw new Error(`no recipe ${key}`);
      return found;
    };
    const named = (key: string) =>
      recipe(key).sources.map((s) => `${s.kind}:${"name" in s ? s.name : ""}`);
    const has = (key: string, ...wanted: string[]) =>
      wanted.every((w) => named(key).includes(w));
    const g = (...n: string[]) => n.map((x) => `genre:${x}`);
    const t = (...n: string[]) => n.map((x) => `tag:${x}`);
    expect(has("punchline", ...t("stand-up", "stand-up comedy"))).toBe(true);
    expect(
      has(
        "life-stories",
        ...t("based on a true story", "based on true story"),
        ...g("Biography"),
      ),
    ).toBe(true);
    expect(named("end-times")).toEqual(
      t(
        "post-apocalyptic",
        "post-apocalyptic future",
        "apocalypse",
        "wasteland",
      ),
    );
    expect(named("disaster-zone")).toEqual(t("disaster", "natural disaster"));
    expect(has("order-in-the-court", ...t("lawyers", "lawyer"))).toBe(true);
    expect(has("drive-in-double", ...t("b-movie", "b movie"))).toBe(true);
    expect(has("one-season-only", ...g("Mini-Series"))).toBe(true);
    expect(recipe("one-season-only").personality).not.toContain("in order");
    expect(has("starport", ...g("Science Fiction", "Sci-Fi"))).toBe(true);
    expect(has("game-night", ...g("Game Show"))).toBe(true);
    expect(named("couch-talk")).toEqual([
      ...g("Talk", "Talk Show"),
      ...t("talk show", "chat show"),
    ]);
    expect(named("matinee-tears").filter((n) => n.startsWith("tag:"))).toEqual(
      t("soap opera"),
    );
    expect(has("sideline", ...g("Sport"))).toBe(true);
    expect(has("open-road", ...g("Travel"))).toBe(true);
    expect(has("simmer", ...g("Food"))).toBe(true);
    expect(has("fixer-hour", ...g("Home and Garden"))).toBe(true);
    expect(has("curtain-call", ...g("Musical"))).toBe(true);
    expect(named("dead-drop")).toEqual(t("spy", "heist", "espionage"));
    expect(recipe("dead-drop").filters?.genres).toContain("Thriller");
    // Catalog 32 (#1013): Documentary genre OR the biography tag, no filter; History alone still does not qualify (#998).
    expect(named("docs-and-dusters")).toEqual([
      ...g("Documentary"),
      ...t("biography"),
    ]);
    expect(recipe("docs-and-dusters").filters).toBeNull();
    expect(named("docs-and-dusters")).not.toContain("genre:History");
    expect(named("front-lines")).not.toContain("genre:War & Politics");
    expect(has("noir-nights", ...g("Film-Noir"))).toBe(true);
    expect(named("neon-rain")).not.toContain("tag:neo-noir");
    expect(has("kung-fu-theater", ...g("Martial Arts"), ...t("samurai"))).toBe(
      true,
    );
    const silver = recipe("silver-screen").sources.find(
      (s) => s.kind === "yearRange",
    );
    expect(silver).toMatchObject({ from: 1920, to: 1949 });
  });

  // Whodunit Isles is Tea Time's mystery lane (#999). Continental Drift's first studio list stays short.
  it("theWorldRecipesTakeTheirStudios", () => {
    const studiosOf = (key: string) => {
      const found = StarterCatalog.recipe(key);
      if (found === null || found.theme === null) {
        throw new Error(`no themed recipe ${key}`);
      }
      return found.theme.themeStudios;
    };
    expect(studiosOf("whodunit-isles")).toEqual(studiosOf("tea-time"));
    expect(StarterCatalog.recipe("whodunit-isles")?.filters?.genres).toEqual([
      "Mystery",
      "Crime",
    ]);
    for (const key of [
      "continental-drift",
      "seoul-sundays",
      "masala-hour",
      "telenovela-tonight",
    ]) {
      expect({ key, any: studiosOf(key).length > 0 }).toEqual({
        key,
        any: true,
      });
    }
    expect(studiosOf("continental-drift").length).toBeLessThanOrEqual(8);
    expect(studiosOf("seoul-sundays")).toHaveLength(5);
    expect(studiosOf("telenovela-tonight")).toHaveLength(4);
  });

  // Catalog 6 (#591) keeps every key, number, band and opt-in flag and the leftovers. It changes what six kids recipes air
  // and one kids ceiling (Small Sleuths, PG to TV-Y7); nothing else moves.
  it("versionSixChangesOnlyTheKidsRecipesIssue591Names", () => {
    expect(new Set(CATALOG_MANIFEST_V6.recipes.keys())).toEqual(
      new Set(CATALOG_MANIFEST_V5.recipes.keys()),
    );
    expect(CATALOG_MANIFEST_V6.leftovers).toEqual(
      CATALOG_MANIFEST_V5.leftovers,
    );
    const before = CATALOG_MANIFEST_V5.recipes;
    const after = CATALOG_MANIFEST_V6.recipes;
    for (const [key, old] of before) {
      const now = after.get(key);
      expect({ key, number: now?.number, band: now?.band }).toEqual({
        key,
        number: old.number,
        band: old.band,
      });
      expect({ key, optIn: now?.optIn }).toEqual({ key, optIn: old.optIn });
      if (key !== "small-sleuths") {
        expect({ key, maxRating: now?.maxRating }).toEqual({
          key,
          maxRating: old.maxRating,
        });
      }
    }
    expect(before.get("small-sleuths")?.maxRating).toBe("PG");
    expect(after.get("small-sleuths")?.maxRating).toBe("TV-Y7");
    const changed = [...before.keys()].filter(
      (key) => before.get(key)?.fingerprint !== after.get(key)?.fingerprint,
    );
    expect(new Set(changed)).toEqual(
      new Set([
        "once-upon",
        "backyard-fort",
        "robot-factory",
        "giggle-garage",
        "little-spirits",
        "little-farm",
      ]),
    );
  });

  // The new source lists, pinned (Saturday Morning is not in them: it stays the flagship).
  it("theKidsRecipesTightenedAtVersionSixHaveTheirNewSources", () => {
    const sources = (key: string) => {
      const found = StarterCatalog.recipe(key);
      if (found === null) throw new Error(`no recipe ${key}`);
      return found.sources.map((s) => `${s.kind}:${"name" in s ? s.name : ""}`);
    };
    const g = (...n: string[]) => n.map((x) => `genre:${x}`);
    const t = (...n: string[]) => n.map((x) => `tag:${x}`);
    expect(sources("once-upon")).toEqual(
      t("fairy tale", "fairy-tale", "folk tale"),
    );
    expect(sources("backyard-fort")).toEqual([
      ...g("Adventure", "Action & Adventure"),
      ...t("adventure"),
    ]);
    expect(sources("robot-factory")).toEqual([
      ...g("Science Fiction", "Sci-Fi & Fantasy"),
      ...t("robots", "space", "sci-fi"),
    ]);
    expect(sources("giggle-garage")).toEqual([
      ...g("Comedy"),
      ...t("silly", "slapstick"),
    ]);
    // Catalog 18 (#1031): the bare Anime genre and tag are no longer sources.
    expect(sources("little-spirits")).toEqual(t("family anime"));
    expect(sources("little-farm")).toEqual([
      ...g("Preschool", "Pre-school"),
      ...t("preschool", "toddler"),
    ]);
    expect(StarterCatalog.recipe("small-sleuths")?.maxRating).toBe("TV-Y7");
    expect(sources("saturday-morning")).toEqual([
      ...g("Animation", "Kids"),
      ...t("cartoon", "shorts", "children"),
    ]);
  });

  // The catalog swap (spec 23) keeps every promise but what the recipes air: the same keys, numbers, bands, opt-in
  // flags and ceilings, and the same leftovers, so no ceiling a channel is scheduled under moves at the swap.
  it("versionThreeKeepsEveryKeyNumberBandAndCeiling", () => {
    expect(new Set(CATALOG_MANIFEST_V2.recipes.keys())).toEqual(
      new Set(CATALOG_MANIFEST_V3.recipes.keys()),
    );
    for (const [key, old] of CATALOG_MANIFEST_V2.recipes) {
      const now = CATALOG_MANIFEST_V3.recipes.get(key);
      expect(now).toBeDefined();
      expect({ key, number: now?.number }).toEqual({ key, number: old.number });
      expect({ key, band: now?.band }).toEqual({ key, band: old.band });
      expect({ key, optIn: now?.optIn }).toEqual({ key, optIn: old.optIn });
      expect({ key, maxRating: now?.maxRating }).toEqual({
        key,
        maxRating: old.maxRating,
      });
      // Every recipe is themed and programmed now, so each airs differently.
      expect({ key, same: old.fingerprint === now?.fingerprint }).toEqual({
        key,
        same: false,
      });
    }
    expect(CATALOG_MANIFEST_V2.leftovers).toEqual(
      CATALOG_MANIFEST_V3.leftovers,
    );
    // Catalog 2's recipes as kept in the code are still what manifest V2 froze.
    const v2 = testCatalog(CATALOG_V2_RECIPES, {
      version: 2,
      leftovers: CATALOG_V2_LEFTOVERS,
    });
    expect(manifestProblems(v2, CATALOG_MANIFEST_V2)).toEqual([]);
  });

  it("versionTwoKeepsEveryVersionOneKeyNumberAndBand", () => {
    for (const [key, old] of CATALOG_MANIFEST_V1.recipes) {
      const now = CATALOG_MANIFEST_V2.recipes.get(key);
      expect({ key, kept: now !== undefined }).toEqual({ key, kept: true });
      expect({ key, number: now?.number }).toEqual({ key, number: old.number });
      expect({ key, band: now?.band }).toEqual({ key, band: old.band });
      expect({ key, optIn: now?.optIn }).toEqual({ key, optIn: old.optIn });
      expect({ key, maxRating: now?.maxRating }).toEqual({
        key,
        maxRating: old.maxRating,
      });
      // Only the grown-up recipes changed what they air.
      expect({
        key,
        same: old.fingerprint === now?.fingerprint,
      }).toEqual({ key, same: old.band === "kids" });
    }
    expect(CATALOG_MANIFEST_V1.leftovers).toEqual(
      CATALOG_MANIFEST_V2.leftovers,
    );
  });

  // Catalog 2's promise (catalog 3's is in catalogV3.test.ts, with the anime exclusions added).
  it("everyGrownUpRecipeExcludesTheKidsGenresAndKidRecipesKeepTheirSources", () => {
    // Exactly the spellings the kid hold recognises, so a grown-up channel drops what a kid channel would take.
    const kidsGenres = KIDS_GENRES.map((name) => ({
      kind: "genre",
      name,
      extras: NO_EXTRAS,
    }));
    for (const recipe of CATALOG_V2_RECIPES) {
      if (recipe.maxRating !== null) {
        expect({ key: recipe.key, exclusions: recipe.exclusions }).toEqual({
          key: recipe.key,
          exclusions: [],
        });
      } else {
        expect({ key: recipe.key, exclusions: recipe.exclusions }).toEqual({
          key: recipe.key,
          exclusions: kidsGenres,
        });
      }
    }
    // A kid recipe of catalog 2 still fingerprints as it did at version 1, tags included.
    for (const [key, old] of CATALOG_MANIFEST_V1.recipes) {
      if (old.band !== "kids") continue;
      const v2 = CATALOG_V2_RECIPES.find((r) => r.key === key) as Recipe;
      expect({ key, fingerprint: fingerprintOf(v2) }).toEqual({
        key,
        fingerprint: old.fingerprint,
      });
    }
    const littleFarm = CATALOG_V2_RECIPES.find((r) => r.key === "little-farm");
    expect(littleFarm?.sources.some((s) => s.kind === "tag")).toBe(true);
  });

  it("catalogSourcesCarryNoExtras", () => {
    for (const recipe of StarterCatalog.recipes) {
      expect({
        key: recipe.key,
        free: [...recipe.sources, ...recipe.exclusions].every(
          (s: Source) => s.extras.size === 0,
        ),
      }).toEqual({ key: recipe.key, free: true });
    }
  });

  it("theKidsLeftoversKeyIsAlwaysShippedWithACeiling", () => {
    const kids = StarterCatalog.leftovers.filter(
      (l) => l.key === "kids-odds-and-ends",
    );
    expect(kids).toHaveLength(1);
    expect(kids[0].maxRating).not.toBeNull();
    expect(StarterCatalog.retiredKeys.has("kids-odds-and-ends")).toBe(false);
    for (const manifest of CATALOG_MANIFESTS) {
      const entry = manifest.leftovers.get("kids-odds-and-ends");
      expect(entry).toBeDefined();
      expect(entry?.maxRating).not.toBeNull();
    }
  });

  it("theFingerprintIsAFixedFunctionOfTheCanonicalText", () => {
    // Worked out independently of this code, so every port must give exactly these.
    const sources: Source[] = [
      { kind: "genre", name: "Sci-Fi", extras: NO_EXTRAS },
      { kind: "tag", name: "café", extras: NO_EXTRAS },
      { kind: "yearRange", from: 1980, to: 1989, extras: NO_EXTRAS },
    ];
    const recipe = recipeOf("alpha", 110, { hints: ["Kaiju"], sources });
    expect(fingerprintOf(recipe)).toBe("a31d4dbdbabab50a");
    expect(fingerprintOf(copyRecipe(recipe, { ordering: "shuffle" }))).toBe(
      "23dbb92882d87475",
    );
  });

  it("whatARecipeAirsIsInTheFingerprint", () => {
    const base = fingerprintOf(plainFirst);
    const changes = [
      copyRecipe(plainFirst, {
        sources: [
          ...plainFirst.sources,
          { kind: "genre", name: "Extra", extras: NO_EXTRAS },
        ],
      }),
      copyRecipe(plainFirst, { sources: [...plainFirst.sources].reverse() }),
      copyRecipe(plainFirst, {
        exclusions: [{ kind: "tag", name: "scary", extras: NO_EXTRAS }],
      }),
      copyRecipe(plainFirst, {
        collectionHints: [...plainFirst.collectionHints, "More"],
      }),
      copyRecipe(plainFirst, { ordering: "chronological" }),
    ];
    for (const changed of changes) {
      expect({
        key: changed.key,
        same: fingerprintOf(changed) === base,
      }).toEqual({ key: changed.key, same: false });
    }
    // Length prefixes keep two texts from reading as one.
    expect(
      fingerprintOf(copyRecipe(plainFirst, { collectionHints: ["ab", "c"] })),
    ).not.toBe(
      fingerprintOf(copyRecipe(plainFirst, { collectionHints: ["a", "bc"] })),
    );
    // A themed recipe's theme and filters are in it too.
    const themed = fingerprintOf(first);
    const theme = first.theme;
    expect(theme).not.toBeNull();
    const t = theme as NonNullable<typeof theme>;
    expect(
      fingerprintOf(
        copyRecipe(first, { theme: { ...t, anchors: [...t.anchors, boxSet] } }),
      ),
    ).not.toBe(themed);
    expect(
      fingerprintOf(
        copyRecipe(first, { theme: { ...t, animeOnly: !t.animeOnly } }),
      ),
    ).not.toBe(themed);
    expect(fingerprintOf(copyRecipe(first, { filters: moviesOnly }))).not.toBe(
      themed,
    );
  });

  it("everKidSafeKeysHoldEveryKidSafeKeyOfTheCatalogAndEveryManifest", () => {
    const current = [
      ...StarterCatalog.recipes.filter((r) => r.kidSafe).map((r) => r.key),
      ...StarterCatalog.leftovers
        .filter((l: LeftoversRecipe) => inRange(BAND_NUMBERS.kids, l.number))
        .map((l) => l.key),
    ];
    expect(current.length).toBeGreaterThan(0);
    for (const key of current) {
      expect(StarterCatalog.EVER_KID_SAFE_KEYS.has(key)).toBe(true);
    }
    for (const manifest of CATALOG_MANIFESTS) {
      // From catalog 8 a ceiling no longer means kid-safe: Family and Teen channels have one too.
      const kept = [
        ...[...manifest.recipes]
          .filter(
            ([, v]) =>
              v.maxRating !== null &&
              (manifest.version < 8 || v.band === "kids"),
          )
          .map(([k]) => k),
        ...[...manifest.leftovers]
          .filter(
            ([, v]) =>
              v.maxRating !== null &&
              (manifest.version < 8 || inRange(BAND_NUMBERS.kids, v.number)),
          )
          .map(([k]) => k),
      ];
      for (const key of kept) {
        expect({
          version: manifest.version,
          key,
          held: StarterCatalog.EVER_KID_SAFE_KEYS.has(key),
        }).toEqual({ version: manifest.version, key, held: true });
      }
    }
    expect(StarterCatalog.EVER_KID_SAFE_KEYS.has("kids-odds-and-ends")).toBe(
      true,
    );
  });

  it("theKidsKeysNowFamilyAreAllEverKidSafe", () => {
    expect(StarterCatalog.KIDS_KEYS_NOW_FAMILY.size).toBeGreaterThan(0);
    for (const key of StarterCatalog.KIDS_KEYS_NOW_FAMILY) {
      expect({ key, held: StarterCatalog.EVER_KID_SAFE_KEYS.has(key) }).toEqual(
        { key, held: true },
      );
    }
  });

  it("theEverKidSafeKeysAreStillTheVersionOneSet", () => {
    expect(StarterCatalog.EVER_KID_SAFE_KEYS).toEqual(
      new Set(keysOf(CATALOG_MANIFEST_V1)),
    );
  });

  it("aChangeToWhatARecipeAirsNeedsANewerVersion", () => {
    const changed: Recipe[][] = [
      withFirst((r) =>
        copyRecipe(r, {
          sources: [
            ...r.sources,
            { kind: "genre", name: "Extra", extras: NO_EXTRAS },
          ],
        }),
      ),
      withFirst((r) =>
        copyRecipe(r, {
          theme:
            r.theme === null
              ? null
              : { ...r.theme, anchors: [...r.theme.anchors, boxSet] },
        }),
      ),
      withFirst((r) => copyRecipe(r, { filters: moviesOnly })),
      withFirst((r) => copyRecipe(r, { maxRating: "G" })),
      [...shipped, recipeOf("brand-new", 598)],
    ];
    for (const recipes of changed) {
      expect(problems(catalog(recipes)).length).toBeGreaterThan(0);
      expect(problems(catalog(recipes, { version: 33 }))).toEqual([]);
    }
    const stricter = StarterCatalog.leftovers.map((l) =>
      l.number === 33 ? { ...l, maxRating: "G" } : l,
    );
    expect(
      problems(catalog(shipped, { leftovers: stricter })).length,
    ).toBeGreaterThan(0);
    expect(
      problems(catalog(shipped, { leftovers: stricter, version: 33 })),
    ).toEqual([]);
  });

  it("aShippedKeyStaysAtItsNumberOrIsRetiredWithIt", () => {
    const moved = withFirst((r) => copyRecipe(r, { number: r.number + 1 }));
    expect(problems(catalog(moved, { version: 33 })).length).toBeGreaterThan(0);

    const dropped = shipped.slice(1);
    expect(problems(catalog(dropped, { version: 33 })).length).toBeGreaterThan(
      0,
    );
    const keyOnly = catalog(dropped, {
      version: 33,
      retiredKeys: new Set([first.key]),
    });
    expect(problems(keyOnly).length).toBeGreaterThan(0);
    const retired = catalog(dropped, {
      version: 33,
      retiredKeys: new Set([first.key]),
      retiredNumbers: new Set([first.number]),
    });
    expect(problems(retired)).toEqual([]);

    const noLeftovers = StarterCatalog.leftovers.filter(
      (l) => l.number !== 199,
    );
    expect(
      problems(catalog(shipped, { leftovers: noLeftovers, version: 33 }))
        .length,
    ).toBeGreaterThan(0);
    // 197 is free (198 is Short Stack's since catalog 26), so the only problem is the move itself.
    expect(shipped.some((r) => r.number === 197)).toBe(false);
    const movedLeftovers = StarterCatalog.leftovers.map((l) =>
      l.number === 199 ? { ...l, number: 197 } : l,
    );
    expect(
      problems(catalog(shipped, { leftovers: movedLeftovers, version: 33 })),
    ).toEqual([
      expect.stringContaining("leftovers odds-and-ends moved from 199 to 197"),
    ]);
  });
});

// The recipes catalog 8 adds (#1002).
const NEW_AT_8: ReadonlySet<string> = new Set([
  "big-screen-toons",
  "popcorn-matinee",
  "starship-sunday",
  "prime-time-pals",
  "homeroom",
  "mask-and-mantle",
  "level-up",
  "popcorn-epic",
  "nervous-laughter",
]);

// The recipes catalog 7 changes (#994, #997 to #1000).
const PACK_AT_7: ReadonlySet<string> = new Set([
  "punchline",
  "game-night",
  "couch-talk",
  "matinee-tears",
  "sideline",
  "open-road",
  "simmer",
  "fixer-hour",
  "curtain-call",
  "order-in-the-court",
  "silver-screen",
  "dead-drop",
  "kung-fu-theater",
  "docs-and-dusters",
  "front-lines",
  "noir-nights",
  "life-stories",
  "disaster-zone",
  "starport",
  "drive-in-double",
  "neon-rain",
  "end-times",
  "whodunit-isles",
  "continental-drift",
  "seoul-sundays",
  "masala-hour",
  "telenovela-tonight",
  "one-season-only",
]);
