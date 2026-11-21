// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { CATALOG_V3_RECIPES } from "./catalogV3Recipes";
import {
  createLeftoversRecipe,
  type LeftoversRecipe,
  type Recipe,
  type StarterCatalogView,
} from "./recipe";

/**
 * The catalog's version. It goes up with any change to what a recipe airs (sources, exclusions, collection hints,
 * ordering), its ceiling or opt-in, what it needs to qualify (`qualifyingBar`), or a recipe or leftovers recipe added
 * or removed. The frozen manifests in the tests hold the catalog to that.
 *
 * Version 2: every recipe outside the Kids band excludes every spelling of the kids' genres the kid hold knows
 * (`KIDS_GENRES`), so kids' shows stop airing on grown-up channels.
 *
 * Version 3 (spec 23): the themed, programmed recipes (`CATALOG_V3_RECIPES`), every key, number, band, ceiling and
 * opt-in kept. A lineup moves to it from the next day boundary (the planner keeps today's rules, D1).
 *
 * Version 5 (the catalog gaps, #786): every key, number, band, ceiling and opt-in kept, and no rules format or hold
 * version changes. Cartoons After Dark takes the Animation genre (not Family); Laugh Track leaves out only the genres
 * that mean "not a sitcom" and Comedy County's twist genres (Comedy County is the channel to watch); the single lanes
 * of a niche theme carry a lower qualifying bar (`"niche"`: 6 usable hours, 4 titles). Unedited starters take it at
 * the next boundary, as for any catalog update.
 *
 * Trade-off of the Family exclusion: an adult cartoon that reaches Cartoons After Dark through a tag or an anchor (not
 * the genre) AND carries the Family genre was on it at catalog 4 and is off it at catalog 5. It then falls to another
 * lane, or to Odds & Ends. That is accepted: Family is the signal that keeps PG family animation, which the grown-up
 * hold passes, off a channel for grown-ups.
 *
 * Version 6 (the kids recipes stop copying Saturday Morning, #591): every key, number, band and opt-in kept, no rules
 * format or hold version changes. Once Upon drops Fantasy, Backyard Fort and Giggle Garage drop the Kids genre and the
 * `children` tag, Robot Factory drops the Kids genre, Little Spirits drops Animation, Little Farm adds the Preschool and
 * Pre-school genres, and Small Sleuths' ceiling goes from PG to TV-Y7 (still kid-safe, so `EVER_KID_SAFE_KEYS` holds it).
 * Unedited starters take it at the next boundary, as for any catalog update.
 */
// Version 4 (the spread day end, ADR-0027): the recipes are unchanged. Catalog 4 means starters at rules format 5: the
// bump makes the planner resolve every unedited starter again, now at 5, through its usual path (a keeper switches at the
// next boundary, any other at once). Edited starters keep their version.
const VERSION = 7;

/** The first catalog version whose starters the planner selects by identity (spec 23). */
const SELECTS_BY_IDENTITY_FROM = 3;

/** The leftovers recipes. The kids' one, `kids-odds-and-ends`, always ships with a ceiling and is never retired. */
const LEFTOVERS: readonly LeftoversRecipe[] = [
  createLeftoversRecipe({
    key: "kids-odds-and-ends",
    name: "Kids' Odds & Ends",
    personality:
      "Whatever the other kids' channels didn't take, still safe to watch.",
    number: 99,
    maxRating: "PG",
  }),
  createLeftoversRecipe({
    key: "odds-and-ends",
    name: "Odds & Ends",
    personality: "Whatever the other channels didn't take. Expect surprises.",
    number: 199,
    maxRating: null,
  }),
];

/**
 * The kid-safe keys of earlier catalogs that this one no longer has as kid-safe recipes. Catalogs 1 and 2 had the same
 * kid keys as catalog 3, so it is empty; a key is added here when a later catalog retires a kid recipe.
 */
const RETIRED_KID_SAFE_KEYS: readonly string[] = [];

/**
 * Every recipe and leftovers key that has ever been kid-safe (a rating ceiling of PG or lower) in any released
 * catalog, retired or not. A stored channel with one of these keys is held to PG whatever its number or `edited`
 * flag, so renumbering it out of the Kids band, or retiring its recipe, never lifts its ceiling. Keys are only ever
 * added here, never removed; the catalog tests hold it to every frozen manifest.
 */
const EVER_KID_SAFE_KEYS: ReadonlySet<string> = new Set([
  ...CATALOG_V3_RECIPES.filter((r) => r.kidSafe).map((r) => r.key),
  ...RETIRED_KID_SAFE_KEYS,
  ...LEFTOVERS.filter((l) => l.maxRating !== null).map((l) => l.key),
]);

/**
 * The starter catalog (spec 12, spec 23): original channel names, each with a one-line personality. A recipe is filled
 * later from whatever the library has, through genre, tag, studio and year-range sources and (from version 3) its
 * theme's anchors, with spelling variants listed as separate sources because scrapers disagree. Spread the numbers out
 * inside a band so later recipes can slot in between; a shipped key or number never changes and is never reused.
 *
 * A recipe key is a persistence identifier: stored lineups, channel IDs and the planner's matching all hang on it. It
 * is frozen once released, and after release only a recipe's `name` and `personality` (its one-line tagline) may
 * change.
 */
export interface StarterCatalogObject extends StarterCatalogView {
  readonly VERSION: number;
  readonly SELECTS_BY_IDENTITY_FROM: number;
  readonly EVER_KID_SAFE_KEYS: ReadonlySet<string>;
  /** The recipe with this key, or null. */
  recipe(key: string): Recipe | null;
}

export const StarterCatalog: StarterCatalogObject = {
  VERSION,
  version: VERSION,
  SELECTS_BY_IDENTITY_FROM,
  selectsByIdentity: VERSION >= SELECTS_BY_IDENTITY_FROM,
  recipes: CATALOG_V3_RECIPES,
  leftovers: LEFTOVERS,
  EVER_KID_SAFE_KEYS,
  retiredNumbers: new Set<number>(),
  retiredKeys: new Set<string>(),
  recipe(key: string): Recipe | null {
    return CATALOG_V3_RECIPES.find((r) => r.key === key) ?? null;
  },
};
