// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  BANDS,
  BAND_NUMBERS,
  createLeftoversRecipe,
  createRecipe,
  type LeftoversRecipe,
  type Recipe,
  type StarterCatalogView,
} from "../engine/lineup/recipe";
import { inRange, LineupDefaults } from "../engine/lineup/lineupDefaults";
import type { Season } from "../engine/lineup/season";
import { NO_EXTRAS, type Source } from "../rules/types";
import { LibraryNames } from "../engine/lineup/libraryNames";
import { CollectionNames, type CanonicalId } from "../model/types";
import { idOf, snapshot } from "./snapshots";

// The catalog-only part of TestCatalog.kt (a test file in the reference): a small catalog, a plain recipe, and `copy`.

export const SERVER: CanonicalId = idOf(0x5e);
export const USER: CanonicalId = idOf(0x5f);
export const NO_NAMES: CollectionNames = new CollectionNames(new Map());

/** A library that holds no names: what a recipe without a theme resolves against. */
export const NO_LIBRARY: LibraryNames = new LibraryNames(
  snapshot({}),
  NO_NAMES,
);

/** The fields of `testCatalog` that are given; the rest default as in the Kotlin `TestCatalog`. */
export interface TestCatalogOptions {
  readonly version: number;
  readonly leftovers: readonly LeftoversRecipe[];
  readonly retiredNumbers: ReadonlySet<number>;
  readonly retiredKeys: ReadonlySet<string>;
}

export const TEST_LEFTOVERS: readonly LeftoversRecipe[] = [
  createLeftoversRecipe({
    key: "kids-odds",
    name: "Kids Odds",
    personality: "Synthetic.",
    number: 33,
    maxRating: "PG",
  }),
  createLeftoversRecipe({
    key: "odds",
    name: "Odds",
    personality: "Synthetic.",
    number: 199,
    maxRating: null,
  }),
];

/** What the planner switches on from a catalog of `TEST_LEFTOVERS`: its picks and the leftovers. */
export const FREE_ON: number =
  LineupDefaults.PLANNER_PICKS + TEST_LEFTOVERS.length;

/**
 * A small catalog for planner tests. Its recipes are unthemed unless a test themes them, and the planner selects over them
 * anyway: that is a test-only shape. Production catalogs are themed throughout, which `starterCatalog.test.ts`
 * (`theShippedCatalogIsThemedThroughout`) guards.
 */
export function testCatalog(
  recipes: readonly Recipe[],
  options: Partial<TestCatalogOptions> = {},
): StarterCatalogView {
  return {
    recipes,
    version: options.version ?? 1,
    leftovers: options.leftovers ?? TEST_LEFTOVERS,
    retiredNumbers: options.retiredNumbers ?? new Set(),
    retiredKeys: options.retiredKeys ?? new Set(),
  };
}

interface RecipeOfOptions {
  readonly optIn?: boolean;
  readonly hints?: readonly string[];
  readonly sources?: readonly Source[];
  readonly season?: Season | null;
}

/** A recipe whose one source is the genre named `key`, in the band its `number` is in. Kids recipes get a G ceiling. */
export function recipeOf(
  key: string,
  number: number,
  options: RecipeOfOptions = {},
): Recipe {
  const band = BANDS.find((b) => inRange(BAND_NUMBERS[b], number));
  if (band === undefined) throw new Error("Collection contains no element");
  return createRecipe({
    key,
    name: `Channel ${key}`,
    personality: "Synthetic.",
    band,
    number,
    optIn: options.optIn ?? false,
    sources: options.sources ?? [
      { kind: "genre", name: key, extras: NO_EXTRAS },
    ],
    exclusions: [],
    maxRating:
      band === "kids" || band === "family" || band === "teen" ? "G" : null,
    ordering: null,
    collectionHints: options.hints ?? [],
    season: options.season ?? null,
  });
}

/** The Kotlin data-class `copy`: `recipe` with `changes`, checked again as a new recipe is. */
export function copyRecipe(
  recipe: Recipe,
  changes: Partial<
    Pick<
      Recipe,
      | "sources"
      | "exclusions"
      | "collectionHints"
      | "ordering"
      | "filters"
      | "theme"
      | "key"
      | "number"
      | "maxRating"
      | "qualifyingBar"
      | "season"
    >
  >,
): Recipe {
  return createRecipe({ ...recipe, ...changes });
}
