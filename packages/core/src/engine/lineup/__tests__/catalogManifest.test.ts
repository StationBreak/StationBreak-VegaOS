// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { KIDS_GENRES } from "../../kidHold";
import { NO_EXTRAS, type Filters, type Source } from "../../../rules/types";
import { CATALOG_V2_RECIPES } from "../../../testing/catalogV2Recipes";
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
import {
  fingerprintOf,
  manifestProblems,
} from "../../../testing/catalogManifest";
import type { LeftoversRecipe, Recipe, StarterCatalogView } from "../recipe";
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
    version: 6,
    leftovers: StarterCatalog.leftovers,
    ...options,
  });
}

function withFirst(change: (r: Recipe) => Recipe): Recipe[] {
  return shipped.map((r) => (r === first ? change(r) : r));
}

function problems(view: StarterCatalogView): string[] {
  return manifestProblems(view, CATALOG_MANIFEST_V6);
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
      CATALOG_MANIFEST_V6.recipes.size,
    );
    expect(CATALOG_MANIFEST_V1.version).toBe(1);
    expect(CATALOG_MANIFEST_V2.version).toBe(2);
    expect(CATALOG_MANIFEST_V3.version).toBe(3);
    expect(CATALOG_MANIFEST_V4.version).toBe(4);
    expect(CATALOG_MANIFEST_V5.version).toBe(5);
    expect(CATALOG_MANIFEST_V6.version).toBe(6);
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
        .map((r) => r.key),
    ];
    expect(new Set(changed)).toEqual(new Set(named));
  });

  // The bar joins the fingerprint only when it is not the standard one, so every earlier manifest still holds.
  it("theQualifyingBarIsInTheFingerprintOnlyWhenItIsNotTheStandardOne", () => {
    const grownUp = CATALOG_V2_RECIPES.find((r) => r.band !== "kids");
    if (grownUp === undefined) throw new Error("no grown-up recipe");
    const standard = fingerprintOf(grownUp);
    expect(
      fingerprintOf(copyRecipe(grownUp, { qualifyingBar: "standard" })),
    ).toBe(standard);
    expect(
      fingerprintOf(copyRecipe(grownUp, { qualifyingBar: "niche" })),
    ).not.toBe(standard);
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
    expect(sources("little-spirits")).toEqual([
      ...g("Anime"),
      ...t("anime", "family anime"),
    ]);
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
      leftovers: StarterCatalog.leftovers,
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
      if (recipe.band === "kids") {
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
      ...StarterCatalog.recipes
        .filter((r) => r.maxRating !== null)
        .map((r) => r.key),
      ...StarterCatalog.leftovers
        .filter((l: LeftoversRecipe) => l.maxRating !== null)
        .map((l) => l.key),
    ];
    expect(current.length).toBeGreaterThan(0);
    for (const key of current) {
      expect(StarterCatalog.EVER_KID_SAFE_KEYS.has(key)).toBe(true);
    }
    for (const manifest of CATALOG_MANIFESTS) {
      for (const key of keysOf(manifest)) {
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
      expect(problems(catalog(recipes, { version: 7 }))).toEqual([]);
    }
    const stricter = StarterCatalog.leftovers.map((l) =>
      l.number === 99 ? { ...l, maxRating: "G" } : l,
    );
    expect(
      problems(catalog(shipped, { leftovers: stricter })).length,
    ).toBeGreaterThan(0);
    expect(
      problems(catalog(shipped, { leftovers: stricter, version: 7 })),
    ).toEqual([]);
  });

  it("aShippedKeyStaysAtItsNumberOrIsRetiredWithIt", () => {
    const moved = withFirst((r) => copyRecipe(r, { number: r.number + 1 }));
    expect(problems(catalog(moved, { version: 7 })).length).toBeGreaterThan(0);

    const dropped = shipped.slice(1);
    expect(problems(catalog(dropped, { version: 7 })).length).toBeGreaterThan(
      0,
    );
    const keyOnly = catalog(dropped, {
      version: 7,
      retiredKeys: new Set([first.key]),
    });
    expect(problems(keyOnly).length).toBeGreaterThan(0);
    const retired = catalog(dropped, {
      version: 7,
      retiredKeys: new Set([first.key]),
      retiredNumbers: new Set([first.number]),
    });
    expect(problems(retired)).toEqual([]);

    const noLeftovers = StarterCatalog.leftovers.filter(
      (l) => l.number !== 199,
    );
    expect(
      problems(catalog(shipped, { leftovers: noLeftovers, version: 7 })).length,
    ).toBeGreaterThan(0);
    const movedLeftovers = StarterCatalog.leftovers.map((l) =>
      l.number === 199 ? { ...l, number: 198 } : l,
    );
    expect(
      problems(catalog(shipped, { leftovers: movedLeftovers, version: 7 }))
        .length,
    ).toBeGreaterThan(0);
  });
});
