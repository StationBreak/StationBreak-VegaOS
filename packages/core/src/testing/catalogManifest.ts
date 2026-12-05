// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { fnv1a64 } from "../primitives/fnv1a64";
import {
  QUALIFYING_BAR,
  bandOf,
  type LeftoversRecipe,
  type Band,
  type Recipe,
  type StarterCatalogView,
} from "../engine/lineup/recipe";
import { SEASON_NAME, seasonWindowOf } from "../engine/lineup/season";
import type { NameMatcher, Theme } from "../engine/lineup/theme";
import type { JsonValue } from "../rules/strictJson";
import {
  FILTER_KIND_WIRE_NAME,
  type Filters,
  type Source,
} from "../rules/types";
import { ORDERING_MODE_WIRE_NAME } from "../rules/vocabulary";

// CatalogManifest.kt (a test file in the reference): the frozen manifests' types, the fingerprint of a recipe, and the
// check of a catalog against a manifest.

/** What a shipped recipe promised: its number, band, opt-in flag and ceiling, and a fingerprint of what it airs. */
export interface ManifestRecipe {
  readonly number: number;
  readonly band: Band;
  readonly optIn: boolean;
  readonly maxRating: string | null;
  readonly fingerprint: string;
}

/** What a shipped leftovers recipe promised. */
export interface ManifestLeftovers {
  readonly number: number;
  readonly maxRating: string | null;
}

/** A frozen record of one shipped catalog version. Never edit one; a new catalog version adds a new manifest. */
export interface CatalogManifest {
  readonly version: number;
  readonly recipes: ReadonlyMap<string, ManifestRecipe>;
  readonly leftovers: ReadonlyMap<string, ManifestLeftovers>;
}

function manifestRecipeOf(recipe: Recipe): ManifestRecipe {
  return {
    number: recipe.number,
    band: recipe.band,
    optIn: recipe.optIn,
    maxRating: recipe.maxRating,
    fingerprint: fingerprintOf(recipe),
  };
}

function manifestRecipeEquals(
  a: ManifestRecipe | undefined,
  b: ManifestRecipe | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  return (
    a.number === b.number &&
    a.band === b.band &&
    a.optIn === b.optIn &&
    a.maxRating === b.maxRating &&
    a.fingerprint === b.fingerprint
  );
}

function manifestLeftoversOf(recipe: LeftoversRecipe): ManifestLeftovers {
  return { number: recipe.number, maxRating: recipe.maxRating };
}

function manifestLeftoversEquals(
  a: ManifestLeftovers | undefined,
  b: ManifestLeftovers | undefined,
): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.number === b.number && a.maxRating === b.maxRating;
}

/**
 * A fingerprint of what `recipe` airs: its sources, exclusions, collection hints and ordering, written as one canonical
 * string (every text length-prefixed, so no separator can be faked) and hashed with 64-bit FNV-1a over its UTF-8 bytes.
 * Nothing platform-specific goes in, so every port gives the same value.
 */
export function fingerprintOf(recipe: Recipe): string {
  let canonical = "sources[";
  for (const s of recipe.sources) canonical += canonicalOfSource(s);
  canonical += "]exclusions[";
  for (const s of recipe.exclusions) canonical += canonicalOfSource(s);
  canonical += "]hints[";
  for (const hint of recipe.collectionHints) canonical += text(hint);
  canonical += "]ordering[";
  canonical +=
    recipe.ordering === null
      ? "-"
      : text(ORDERING_MODE_WIRE_NAME[recipe.ordering]);
  canonical += "]";
  if (recipe.filters !== null) {
    canonical += "filters[" + canonicalOfFilters(recipe.filters) + "]";
  }
  if (recipe.theme !== null) {
    canonical += "theme[" + canonicalOfTheme(recipe.theme) + "]";
  }
  // Catalog 5: only a lower bar is written, so a recipe at the standard one keeps its earlier fingerprint. The values
  // are in it, so changing what the lower bar means needs a newer catalog.
  if (recipe.qualifyingBar !== "standard") {
    const bar = QUALIFYING_BAR[recipe.qualifyingBar];
    canonical += `bar[${bar.usableMs},${bar.titles}]`;
  }
  // Catalog 12: only a seasonal recipe writes its season and window, so every other keeps its fingerprint.
  if (recipe.season !== null) {
    const w = seasonWindowOf(recipe.season);
    canonical += `season[${SEASON_NAME[recipe.season]},${w.startMonth}/${w.startDay}-${w.endMonth}/${w.endDay}]`;
  }
  return hashOf(canonical);
}

/**
 * What `catalog` breaks of `manifest`'s promises, empty when it keeps them all. Every shipped key is still in the
 * catalog at the same number and band, or is retired with its number. A catalog that has not moved past the
 * manifest's version has exactly the manifest's recipes and leftovers, with equal entries.
 */
export function manifestProblems(
  catalog: StarterCatalogView,
  manifest: CatalogManifest,
): string[] {
  const problems: string[] = [];
  const shippedRecipes = new Map(
    [...manifest.recipes].map(([key, shipped]): [string, ManifestRecipe] => [
      key,
      inTodaysBands(shipped, manifest.version),
    ]),
  );
  const recipes = new Map(catalog.recipes.map((r) => [r.key, r]));
  const leftovers = new Map(catalog.leftovers.map((l) => [l.key, l]));
  for (const [key, shipped] of shippedRecipes) {
    const recipe = recipes.get(key);
    if (recipe === undefined) {
      problems.push(...retirementProblems(catalog, key, shipped.number));
    } else if (
      (recipe.number !== shipped.number || recipe.band !== shipped.band) &&
      !waived(catalog, manifest, key, recipe.number)
    ) {
      problems.push(
        `${key} moved from ${shipped.number} (${shipped.band}) to ${recipe.number} (${recipe.band})`,
      );
    }
  }
  for (const [key, shipped] of manifest.leftovers) {
    const recipe = leftovers.get(key);
    if (recipe === undefined) {
      problems.push(...retirementProblems(catalog, key, shipped.number));
    } else if (
      recipe.number !== shipped.number &&
      !waived(catalog, manifest, key, recipe.number)
    ) {
      problems.push(
        `leftovers ${key} moved from ${shipped.number} to ${recipe.number}`,
      );
    }
  }
  if (catalog.version <= manifest.version) {
    const now = new Map(
      catalog.recipes.map((r): [string, ManifestRecipe] => [
        r.key,
        manifestRecipeOf(r),
      ]),
    );
    const changed = [...new Set([...now.keys(), ...shippedRecipes.keys()])]
      .filter((k) => !manifestRecipeEquals(now.get(k), shippedRecipes.get(k)))
      .sort(compareText);
    if (changed.length > 0) {
      problems.push(
        `recipes changed without a new catalog version: ${listText(changed)}`,
      );
    }
    const nowLeftovers = new Map(
      catalog.leftovers.map((l): [string, ManifestLeftovers] => [
        l.key,
        manifestLeftoversOf(l),
      ]),
    );
    const keys = new Set([
      ...nowLeftovers.keys(),
      ...manifest.leftovers.keys(),
    ]);
    const changedLeftovers = [...keys]
      .filter(
        (k) =>
          !manifestLeftoversEquals(
            nowLeftovers.get(k),
            manifest.leftovers.get(k),
          ),
      )
      .sort(compareText);
    if (changedLeftovers.length > 0) {
      problems.push(
        `leftovers changed without a new catalog version: ${listText(changedLeftovers)}`,
      );
    }
  }
  return problems;
}

/**
 * The one owner-approved exception to "a shipped number never changes" (pre-release only, #1002, see `starterCatalog.ts`):
 * the keys catalog 8 moved, with the number each took. A catalog at version 8 or later may have these keys at these numbers
 * (and in their new bands) against any earlier manifest; any other move still fails. The never-reuse rule resumes after v1.
 */
export const NUMBERS_WAIVED_AT_8: ReadonlyMap<string, number> = new Map([
  ["little-farm", 2],
  ["sing-along-station", 4],
  ["saturday-morning", 6],
  ["backyard-fort", 8],
  ["critter-channel", 10],
  ["robot-factory", 12],
  ["hey-science", 14],
  ["pocket-heroes", 16],
  ["flipbook", 18],
  ["snowglobe", 20],
  ["giggle-garage", 22],
  ["wheels-and-whistles", 24],
  ["small-sleuths", 26],
  ["once-upon", 36],
  ["rainy-day-matinee", 39],
  ["little-spirits", 42],
  ["spooky-sleepover", 45],
  ["kids-odds-and-ends", 33],
]);

/**
 * The same exception for catalog 12 (the seasonal band, #592, owner-approved pre-release, the issue says the two need not
 * keep their numbers): the two holiday keys and the number each took in the Seasonal band. Their old numbers (182 and 340)
 * are retired. A catalog at version 12 or later may have these keys at these numbers against any earlier manifest; any
 * other move still fails.
 */
export const NUMBERS_WAIVED_AT_12: ReadonlyMap<string, number> = new Map([
  ["always-december", 900],
  ["jack-o-lantern-lounge", 910],
]);

/**
 * The same exception for catalog 13 (Oddly Funny into General, #1000, owner-approved pre-release): the key and the number
 * it took. Its old number (528) is retired. A catalog at version 13 or later may have this key at this number against any
 * earlier manifest; any other move still fails.
 */
export const NUMBERS_WAIVED_AT_13: ReadonlyMap<string, number> = new Map([
  ["satire-desk", 190],
]);

function waived(
  catalog: StarterCatalogView,
  manifest: CatalogManifest,
  key: string,
  number: number,
): boolean {
  return (
    (manifest.version < 8 &&
      catalog.version >= 8 &&
      NUMBERS_WAIVED_AT_8.get(key) === number) ||
    (manifest.version < 12 &&
      catalog.version >= 12 &&
      NUMBERS_WAIVED_AT_12.get(key) === number) ||
    (manifest.version < 13 &&
      catalog.version >= 13 &&
      NUMBERS_WAIVED_AT_13.get(key) === number)
  );
}

// The Kids band was 1 to 99 before catalog 8; a manifest of an earlier version says kids for every number in it, and the
// number tells the band it is in today (kids, family or teen). Manifests are never edited, so this reads them.
function inTodaysBands(
  shipped: ManifestRecipe,
  version: number,
): ManifestRecipe {
  if (version >= 8 || shipped.band !== "kids") return shipped;
  const band = bandOf(shipped.number);
  if (band === null) throw new Error("Required value was null.");
  return { ...shipped, band };
}

function retirementProblems(
  catalog: StarterCatalogView,
  key: string,
  number: number,
): string[] {
  if (!catalog.retiredKeys.has(key)) {
    return [`${key} left the catalog without being retired`];
  }
  if (!catalog.retiredNumbers.has(number)) {
    return [`${key} was retired but its number ${number} was not`];
  }
  return [];
}

function listText(values: readonly string[]): string {
  return `[${values.join(", ")}]`;
}

/** Code-unit order, as Kotlin's `String` comparison. */
function compareText(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

// Catalog sources carry no unknown fields (a test checks it), so extras stay out of the text; one would fail here.
function canonicalOfSource(source: Source): string {
  if (source.extras.size !== 0) {
    throw new RangeError("A catalog source has no extras");
  }
  let body: string;
  switch (source.kind) {
    case "genre":
      body = "genre" + text(source.name);
      break;
    case "tag":
      body = "tag" + text(source.name);
      break;
    case "yearRange":
      body = `years(${source.from},${source.to})`;
      break;
    case "collection":
      body = `collection(${source.id})`;
      break;
    case "library":
      body = `library(${source.id})`;
      break;
    case "series":
      body = `series(${source.id})`;
      break;
    case "item":
      body = `item(${source.id})`;
      break;
    case "studio":
      body = "studio" + text(source.name);
      break;
  }
  return body + ";";
}

function numberText(value: number | null): string {
  return value === null ? "null" : String(value);
}

function canonicalOfFilters(filters: Filters): string {
  let out = "";
  const lists: ReadonlyArray<readonly [string, readonly string[] | null]> = [
    ["g", filters.genres],
    ["t", filters.tags],
    ["s", filters.studios],
    ["n", filters.notGenres],
  ];
  for (const [label, names] of lists) {
    out += label + "[";
    if (names !== null) for (const name of names) out += text(name);
    out += names === null ? "-]" : "]";
  }
  out +=
    "years" + numberText(filters.yearFrom) + ":" + numberText(filters.yearTo);
  out +=
    "run" +
    numberText(filters.minRuntimeMinutes) +
    ":" +
    numberText(filters.maxRuntimeMinutes);
  out +=
    "ep" +
    numberText(filters.episodeMinRuntimeMinutes) +
    ":" +
    numberText(filters.episodeMaxRuntimeMinutes);
  out +=
    "mv" +
    numberText(filters.movieMinRuntimeMinutes) +
    ":" +
    numberText(filters.movieMaxRuntimeMinutes);
  out +=
    "kind" +
    (filters.kind === null ? "-" : text(FILTER_KIND_WIRE_NAME[filters.kind]));
  out += "extras" + canonicalOfJson(filters.extras);
  out += "yearsExtras" + canonicalOfJson(filters.yearsExtras);
  out += "runtimeExtras" + canonicalOfJson(filters.runtimeExtras);
  out += "episodeRuntimeExtras" + canonicalOfJson(filters.episodeRuntimeExtras);
  out += "movieRuntimeExtras" + canonicalOfJson(filters.movieRuntimeExtras);
  return out;
}

// JSON with object keys in sorted order, every text length-prefixed.
function canonicalOfJson(element: JsonValue): string {
  if (element === null) return "null";
  if (typeof element === "string") return "s" + text(element);
  if (typeof element === "boolean") return "p" + text(String(element));
  if (Array.isArray(element)) {
    return "[" + element.map(canonicalOfJson).join(",") + "]";
  }
  if (element instanceof Map) {
    const entries = [...element.entries()].sort(([a], [b]) =>
      compareText(a, b),
    );
    return (
      "{" +
      entries
        .map(([key, value]) => text(key) + canonicalOfJson(value))
        .join(",") +
      "}"
    );
  }
  return "p" + text(element.text);
}

function canonicalOfMatcher(matcher: NameMatcher): string {
  return matcher.kind + text(matcher.folded);
}

function canonicalOfTheme(theme: Theme): string {
  let out = "anchors[";
  for (const anchor of theme.anchors) {
    out += anchor.kind + canonicalOfMatcher(anchor.match);
  }
  out += "]studios[";
  for (const studio of theme.themeStudios) out += canonicalOfMatcher(studio);
  out += "]format";
  switch (theme.format) {
    case null:
      out += "-";
      break;
    case "films":
      out += "films";
      break;
    case "shortSeries":
      out += "short-series";
      break;
  }
  out += "anime" + String(theme.animeOnly);
  // Catalog 17: only a recipe that asks for it writes it, so every other keeps its fingerprint.
  if (theme.adultSignalOnGenreEntry === true) out += "adultsignal";
  // Catalog 19: likewise for the titles a recipe keeps out.
  const keepOut = theme.keepOutTitles ?? [];
  if (keepOut.length > 0) {
    out += "keepout[";
    for (const matcher of keepOut) out += canonicalOfMatcher(matcher);
    out += "]";
  }
  return out;
}

const encoder = new TextEncoder();

// A text with its UTF-8 byte length in front, so the canonical string cannot be read two ways.
function text(value: string): string {
  return `${encoder.encode(value).length}:${value}`;
}

const HEX_DIGITS = 16;

function hashOf(value: string): string {
  return fnv1a64(encoder.encode(value))
    .toString(HEX_DIGITS)
    .padStart(HEX_DIGITS, "0");
}
