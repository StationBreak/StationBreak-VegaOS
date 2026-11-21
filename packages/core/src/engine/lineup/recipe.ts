// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { isValidRecipeKey } from "../../primitives/seeds";
import { ratingRank } from "../../rules/rating";
import type { Filters, Source } from "../../rules/types";
import { RATINGS, type OrderingMode } from "../../rules/vocabulary";
import { CurationDefaults } from "./curation/curationDefaults";
import { inRange, type IntRange } from "./lineupDefaults";
import type { Theme } from "./theme";

/**
 * The cable-style number bands, in order. Shipped default numbers stay inside their band and are never reused (catalog 8
 * moved the young channels once, with the owner's pre-release waiver; see `starterCatalog.ts`). The three young bands are
 * age ordered (#1002, ADR-0028): Kids 1 to 33, Family 34 to 66, Teen 67 to 99. Each carries a rating ceiling.
 */
export const BANDS = [
  "kids",
  "family",
  "teen",
  "general",
  "drama",
  "genre",
  "world",
  "premium",
] as const;

export type Band = (typeof BANDS)[number];

/** The numbers of each band (`Band.numbers`). */
export const BAND_NUMBERS: Readonly<Record<Band, IntRange>> = {
  kids: { first: 1, last: 33 },
  family: { first: 34, last: 66 },
  teen: { first: 67, last: 99 },
  general: { first: 100, last: 199 },
  drama: { first: 200, last: 299 },
  genre: { first: 300, last: 399 },
  world: { first: 400, last: 499 },
  premium: { first: 500, last: 599 },
};

/** The band `number` is in, or null when it is in none (the custom, seasonal and any other range). */
export function bandOf(number: number): Band | null {
  return BANDS.find((band) => inRange(BAND_NUMBERS[band], number)) ?? null;
}

/** True for the three young bands, whose channels carry a rating ceiling. */
export function isYoungBand(band: Band): boolean {
  return band === "kids" || band === "family" || band === "teen";
}

/** The highest ceiling a young band allows: PG (Kids, Family) or TV-14 (Teen, the PG-13 / TV-14 tier). */
export function ceilingLimitOf(band: Band): string | null {
  switch (band) {
    case "kids":
    case "family":
      return "PG";
    case "teen":
      return "TV-14";
    default:
      return null;
  }
}

function withinLimit(rating: string | null, limit: string): boolean {
  const rank = ratingRank(rating);
  const top = ratingRank(limit);
  if (top === null) throw new Error("Required value was null.");
  return rank !== null && rank <= top;
}

/**
 * Kid recipes numbered outside the Kids band: Lights Out, Tall Tales Club and Tiny Chefs keep their numbers (44, 72, 80)
 * until #995 and #996 merge or cut them, so by number they sit in the Family and Teen bands. They are still kid recipes
 * (kids-only, a kid ceiling). Delete this set with those recipes.
 */
export const KIDS_NUMBERED_OUTSIDE_BAND: ReadonlySet<string> = new Set([
  "lights-out",
  "tall-tales-club",
  "tiny-chefs",
]);

/**
 * What a starter must hold to qualify as a channel (catalog 5, #786). It is recipe data, frozen in the catalog manifest,
 * so it depends on the catalog and the library only, never on which channels are on, and the selection rounds still
 * settle. `standard` is the global bar (12 usable hours, 6 titles; a kid channel 4 titles). `niche` is 6 usable hours
 * and 4 titles, so a thin shelf of a niche theme still gets a channel. Which recipes carry it is a judgement call,
 * recorded by name in the catalog (the `bar: "niche"` recipes of `catalogV3Recipes.ts`) and pinned in
 * `catalogGaps.test.ts`; no rule derives it. A kid recipe never has it. An edited starter is not selected by the
 * planner, and keeps its recipe's bar wherever the planner reads its stats.
 */
export type QualifyingBar = "standard" | "niche";

/** The usable airtime and the titles a channel of each `QualifyingBar` needs (`usableMs` is a Kotlin `Long`). */
export const QUALIFYING_BAR: Readonly<
  Record<QualifyingBar, { readonly usableMs: bigint; readonly titles: number }>
> = {
  standard: {
    usableMs: CurationDefaults.MIN_USABLE_MS,
    titles: CurationDefaults.MIN_TITLES,
  },
  niche: {
    usableMs: CurationDefaults.MIN_USABLE_MS_NICHE,
    titles: CurationDefaults.MIN_TITLES_NICHE,
  },
};

/**
 * A themed channel the catalog can fill from a library. `sources` and `exclusions` are portable (genre, tag, year
 * range); `collectionHints` are collection names turned into collection sources by ID, from the collections the server
 * has now. A young-band recipe (Kids, Family, Teen) carries a `maxRating`, a rating-ladder name no higher than its band's
 * limit (PG, PG, TV-14); a grown-up recipe carries none. `qualifyingBar` is the standard one unless the catalog names the recipe as the single lane of a
 * niche theme; a kid recipe always has the standard bar. Build one with `createRecipe`, which holds the Kotlin `init` checks.
 */
export interface Recipe {
  readonly key: string;
  readonly name: string;
  readonly personality: string;
  readonly band: Band;
  readonly number: number;
  readonly optIn: boolean;
  readonly sources: readonly Source[];
  readonly exclusions: readonly Source[];
  readonly maxRating: string | null;
  readonly ordering: OrderingMode | null;
  readonly collectionHints: readonly string[];
  readonly filters: Filters | null;
  readonly theme: Theme | null;
  readonly qualifyingBar: QualifyingBar;
  /** True for a kids-only recipe: the Kids band, or one of the three kept outside it for now. */
  readonly kidSafe: boolean;
  /** True when the channel is programmed: its order is curated. */
  readonly curated: boolean;
  /** True for a guest-only channel: one of its sources is a year range (a decade). */
  readonly guestOnly: boolean;
  /** The genres the recipe is about: its genre sources, then the genres of its filters, once each, in order. */
  readonly themeGenres: readonly string[];
  /** The tags the recipe is about: its tag sources, then the tags of its filters, once each, in order. */
  readonly themeTags: readonly string[];
}

/** The fields of a `Recipe` that are given; `filters` and `theme` default to null. */
export type RecipeInput = Omit<
  Recipe,
  | "filters"
  | "theme"
  | "qualifyingBar"
  | "kidSafe"
  | "curated"
  | "guestOnly"
  | "themeGenres"
  | "themeTags"
> & {
  readonly filters?: Filters | null;
  readonly theme?: Theme | null;
  readonly qualifyingBar?: QualifyingBar;
};

function distinct(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}

/**
 * The recipe of `input`. Throws `RangeError` where the Kotlin `init` block's `require` fails, in the same order and
 * with the same messages.
 */
export function createRecipe(input: RecipeInput): Recipe {
  const filters = input.filters ?? null;
  const theme = input.theme ?? null;
  const kidSafe =
    input.band === "kids" || KIDS_NUMBERED_OUTSIDE_BAND.has(input.key);
  if (!isValidRecipeKey(input.key)) {
    throw new RangeError("The recipe key is not valid");
  }
  if (!inRange(BAND_NUMBERS[input.band], input.number)) {
    throw new RangeError("The number is outside the band");
  }
  if (isYoungBand(input.band) !== (input.maxRating !== null)) {
    throw new RangeError(
      "A young-band recipe has a rating ceiling, any other has none",
    );
  }
  if (input.maxRating !== null && !RATINGS.has(input.maxRating)) {
    throw new RangeError("The rating ceiling is not on the ladder");
  }
  const limit = ceilingLimitOf(input.band);
  if (limit !== null && !withinLimit(input.maxRating, limit)) {
    throw new RangeError("The ceiling is above the band's limit");
  }
  // Stricter than the reference (a deliberate divergence, #221): its Recipe.kt holds a young-band recipe only to the
  // band's limit, so a kid-safe key kept outside the Kids band could carry TV-14 in Teen, or none in General. A kid-safe
  // recipe here always has a ceiling of PG or lower, wherever its number sits.
  if (kidSafe && !withinLimit(input.maxRating, "PG")) {
    throw new RangeError("A kid-safe recipe has a ceiling of PG or lower");
  }
  if (input.sources.length === 0) {
    throw new RangeError("A recipe needs a source");
  }
  if (![...input.sources, ...input.exclusions].every(isPortable)) {
    throw new RangeError("A recipe uses genre, tag, studio, year range");
  }
  const qualifyingBar = input.qualifyingBar ?? "standard";
  if (kidSafe && qualifyingBar !== "standard") {
    throw new RangeError("A kid recipe has the standard qualifying bar");
  }
  if (theme !== null) {
    if (input.ordering !== "curated") {
      throw new RangeError("A themed recipe is programmed (curated)");
    }
    if (input.collectionHints.length !== 0) {
      throw new RangeError("A themed recipe has no collection hints");
    }
  }
  const themeGenres = distinct([
    ...input.sources.flatMap((s) => (s.kind === "genre" ? [s.name] : [])),
    ...(filters?.genres ?? []),
  ]);
  const themeTags = distinct([
    ...input.sources.flatMap((s) => (s.kind === "tag" ? [s.name] : [])),
    ...(filters?.tags ?? []),
  ]);
  return {
    key: input.key,
    name: input.name,
    personality: input.personality,
    band: input.band,
    number: input.number,
    optIn: input.optIn,
    sources: input.sources,
    exclusions: input.exclusions,
    maxRating: input.maxRating,
    ordering: input.ordering,
    collectionHints: input.collectionHints,
    filters,
    theme,
    qualifyingBar,
    kidSafe,
    curated: input.ordering === "curated",
    guestOnly: input.sources.some((s) => s.kind === "yearRange"),
    themeGenres,
    themeTags,
  };
}

function isPortable(source: Source): boolean {
  switch (source.kind) {
    case "genre":
    case "tag":
    case "yearRange":
    case "studio":
      return true;
    default:
      return false;
  }
}

/** A channel that airs what no other switched-on channel does. Its pool is computed by the engine, not by rules. */
export interface LeftoversRecipe {
  readonly key: string;
  readonly name: string;
  readonly personality: string;
  readonly number: number;
  readonly maxRating: string | null;
}

/** The leftovers recipe of `input`. Throws `RangeError` where the Kotlin `init` block's `require` fails. */
export function createLeftoversRecipe(input: LeftoversRecipe): LeftoversRecipe {
  if (!isValidRecipeKey(input.key)) {
    throw new RangeError("The recipe key is not valid");
  }
  const band = bandOf(input.number);
  if (band === null || !(isYoungBand(band) || band === "general")) {
    throw new RangeError(
      "The number is outside the Kids, Family, Teen and General bands",
    );
  }
  if (input.maxRating !== null && !RATINGS.has(input.maxRating)) {
    throw new RangeError("The rating ceiling is not on the ladder");
  }
  const limit = ceilingLimitOf(band);
  if (limit !== null) {
    if (!withinLimit(input.maxRating, limit)) {
      throw new RangeError(
        "A young band's leftovers need a ceiling within the band's limit",
      );
    }
  } else if (input.maxRating !== null) {
    throw new RangeError("Grown-up leftovers have no rating ceiling");
  }
  return { ...input };
}

/** What the lineup builder reads from a catalog. Tests pass small ones. */
export interface StarterCatalogView {
  readonly version: number;
  readonly recipes: readonly Recipe[];
  readonly leftovers: readonly LeftoversRecipe[];
  /** Numbers that shipped once and are never used again. */
  readonly retiredNumbers: ReadonlySet<number>;
  /** Keys that shipped once and are never used again. */
  readonly retiredKeys: ReadonlySet<string>;
  /**
   * True when the planner chooses this catalog's starters by identity (`Selection.select`, spec 23) rather than by
   * ranking: catalog version 3 on (`StarterCatalog.SELECTS_BY_IDENTITY_FROM`). Every recipe of such a catalog is
   * themed (a test holds the shipped catalog to it).
   */
  readonly selectsByIdentity: boolean;
}
