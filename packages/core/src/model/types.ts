/**
 * The Kotlin model types of `core:model`, in TypeScript: `MediaItem.kt`, `SeriesInfo.kt`, `Library.kt`,
 * `Collections.kt`, `CollectionNames.kt`, `schedule/FilmCollections.kt`, `schedule/ScheduleItem.kt` and the
 * `RuntimeFilter` of `schedule/PlayLimits.kt`, together with `RuleSnapshot.kt`.
 *
 * A Kotlin `data class` is a readonly interface here, and its `init { require(...) }` becomes a `checkX` function that
 * throws [ModelError] with the same reason. A Kotlin `Long` is a `bigint`, an `Int` a `number`. A Kotlin value
 * defaults stay with the Kotlin side: every field of an interface is required, and a field the Kotlin leaves nullable
 * is `T | null`, never optional.
 */

import { strictId } from "../primitives/canonicalId";
import { foldNames, foldStudioNames, type NameFolds } from "./nameFold";
import { studioKeys2 } from "./studioFold2";

/** What the model rejects: a `require(...)` of a Kotlin `init` block, with that block's reason. */
export class ModelError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "ModelError";
  }
}

/** A canonical item ID: exactly 32 lower-case hexadecimal characters (Kotlin `CanonicalId`). */
export type CanonicalId = string & { readonly __brand: "CanonicalId" };

/**
 * [text] as a canonical item ID, when `strictId` accepts it. Anything else is not an ID: a braced or hyphenated form is
 * normalised by `normaliseId` before it gets here.
 */
export function canonicalIdOrNull(text: string): CanonicalId | null {
  const strict = strictId(text);
  return strict === null ? null : (strict as CanonicalId);
}

/** [text] as a canonical item ID; throws [ModelError] when `strictId` does not accept it. */
export function canonicalId(text: string): CanonicalId {
  const id = canonicalIdOrNull(text);
  if (id === null)
    throw new ModelError("An item ID is 32 lower-case hexadecimal characters");
  return id;
}

// ---------------------------------------------------------------------------------------------------------------
// MediaItem.kt
// ---------------------------------------------------------------------------------------------------------------

/** What an item is, coarsely. Anything the server adds later reads as `Other`, never an error. */
export const ITEM_KINDS = [
  "Movie",
  "Series",
  "Season",
  "Episode",
  "Video",
  "MusicVideo",
  "Folder",
  "Other",
] as const;

export type ItemKind = (typeof ITEM_KINDS)[number];

/**
 * An item as the server describes it. `runtime` is null when the server doesn't say; `parentId` is the folder or
 * library the item is in. Every optional field of the Kotlin class may be absent there, because an incomplete server
 * answer must never fail a page: `dateCreated` (milliseconds since 1970-01-01T00:00:00Z, the server's own UTC moment),
 * `genres`, `tags` and `studios` (empty when the server sends none), and `seriesId`, `seasonId`, `seasonNumber` and
 * `episodeNumber`, which only mean something for an episode (`seasonId` is null for an episode with no season folder).
 * `runtime` is in whole milliseconds, exactly as the rules format maps it; `premiereDate` is the UTC calendar date of
 * the premiere as `YYYY-MM-DD`. `officialRating` is the server's text as sent: null, `""` and `" "` are three different
 * values. `providerIds` are the item's ids at outside databases, already cleaned: keys [a-z0-9._-]{1,32}, values
 * printable ASCII, no spaces, ';' or '=', at most 64 chars, at most eight; never log them.
 *
 * The Kotlin defaults are `null` for every nullable field and empty for every list and map.
 */
export interface MediaItem {
  readonly id: CanonicalId;
  readonly name: string;
  readonly kind: ItemKind;
  readonly runtime: bigint | null;
  readonly parentId: CanonicalId | null;
  readonly dateCreated: bigint | null;
  readonly premiereDate: string | null;
  readonly productionYear: number | null;
  readonly officialRating: string | null;
  readonly genres: readonly string[];
  readonly tags: readonly string[];
  readonly seriesId: CanonicalId | null;
  readonly seasonId: CanonicalId | null;
  readonly seasonNumber: number | null;
  readonly episodeNumber: number | null;
  readonly studios: readonly string[];
  readonly providerIds: ReadonlyMap<string, string>;
}

/** One page of a library: `totalCount` counts every item, `items` the ones from `startIndex` on. */
export interface ItemPage {
  readonly totalCount: number;
  readonly startIndex: number;
  readonly items: readonly MediaItem[];
}

/**
 * One page of a library's video items for the cache. `totalCount` is the whole library's count and is present only on
 * the first page (`startIndex` 0), because the server is asked for it once. `items` are in a stable order: for a
 * library that doesn't change, a page boundary never skips or repeats an item.
 */
export interface LibraryItemsPage {
  readonly startIndex: number;
  readonly totalCount: number | null;
  readonly items: readonly MediaItem[];
}

/** One page of item IDs, to find what the server no longer has. `totalCount` works as in [LibraryItemsPage]. */
export interface ItemIdPage {
  readonly startIndex: number;
  readonly totalCount: number | null;
  readonly ids: readonly CanonicalId[];
}

// ---------------------------------------------------------------------------------------------------------------
// SeriesInfo.kt
// ---------------------------------------------------------------------------------------------------------------

/**
 * A series as the server describes it, for the library cache: the fields a channel rule can match on that an episode
 * does not carry. `officialRating` is the server's text exactly as sent: null when it sends none, and `""` and `" "`
 * are kept as they are, never trimmed and never read as null. `genres`, `tags` and `studios` are in the server's order
 * and empty when it sends none. `providerIds` works as on [MediaItem]: cleaned; never log them.
 */
export interface SeriesInfo {
  readonly id: CanonicalId;
  readonly name: string;
  readonly officialRating: string | null;
  readonly genres: readonly string[];
  readonly tags: readonly string[];
  readonly studios: readonly string[];
  readonly providerIds: ReadonlyMap<string, string>;
}

/** One page of a library's series for the cache. `totalCount` works as in [LibraryItemsPage]: page one only. */
export interface SeriesPage {
  readonly startIndex: number;
  readonly totalCount: number | null;
  readonly series: readonly SeriesInfo[];
}

// ---------------------------------------------------------------------------------------------------------------
// Library.kt
// ---------------------------------------------------------------------------------------------------------------

/** The kinds of library StationBreak can build channels from: the video-capable ones. */
export const LIBRARY_KINDS = [
  "Movies",
  "TvShows",
  "Mixed",
  "HomeVideos",
  "MusicVideos",
] as const;

export type LibraryKind = (typeof LIBRARY_KINDS)[number];

/** A library on the server the user can pick content from. Music, playlists and boxsets are never one. */
export interface Library {
  readonly id: CanonicalId;
  readonly name: string;
  readonly kind: LibraryKind;
}

// ---------------------------------------------------------------------------------------------------------------
// Collections.kt
// ---------------------------------------------------------------------------------------------------------------

/**
 * A collection (a Jellyfin BoxSet) as the server describes it, for the library cache. A collection belongs to no
 * library. `name` is text a person typed: it is stored, and never logged at info level or above.
 */
export interface CollectionInfo {
  readonly id: CanonicalId;
  readonly name: string;
}

/** One page of the BoxSets the account can see. `totalCount` works as in [LibraryItemsPage]: page one only. */
export interface CollectionPage {
  readonly startIndex: number;
  readonly totalCount: number | null;
  readonly collections: readonly CollectionInfo[];
}

/**
 * What a collection's member is, coarsely. The adapter only maps the server's type to a kind; the sync decides what to
 * store and what to skip. A BoxSet inside a BoxSet is `Collection` and is never followed. Anything else the server
 * holds in a collection (music, photos, a type added later) reads as `Other`, never an error.
 */
export const COLLECTION_MEMBER_KINDS = [
  "Movie",
  "Episode",
  "Series",
  "Season",
  "Collection",
  "Other",
] as const;

export type CollectionMemberKind = (typeof COLLECTION_MEMBER_KINDS)[number];

/** One direct member of a collection: its `id` and what it is. A member is read for its ID and kind. */
export interface CollectionMember {
  readonly id: CanonicalId;
  readonly kind: CollectionMemberKind;
}

/** One page of a collection's direct members. `totalCount` works as in [LibraryItemsPage]: page one only. */
export interface CollectionMemberPage {
  readonly startIndex: number;
  readonly totalCount: number | null;
  readonly members: readonly CollectionMember[];
}

// ---------------------------------------------------------------------------------------------------------------
// CollectionNames.kt
// ---------------------------------------------------------------------------------------------------------------

/** The natural order of two canonical IDs: code unit by code unit, which is Kotlin's `String.compareTo`. */
function compareIds(a: CanonicalId, b: CanonicalId): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * The current names of an account's collections that are not deleted, by ID. A rule snapshot holds no names, so a
 * collection hint ("Kaiju") is matched against these. A name is text a person typed: `toString` shows only how many
 * there are, so a name never reaches a log.
 */
export class CollectionNames {
  // Copied once and kept in canonical-ID order, so `ids` has one order wherever the names came from.
  private readonly byId: ReadonlyMap<CanonicalId, string>;

  constructor(names: ReadonlyMap<CanonicalId, string>) {
    const sorted = [...names.entries()].sort((a, b) => compareIds(a[0], b[0]));
    this.byId = new Map(sorted);
  }

  /** The name of the collection `id`, or null when it is not one of these (unknown, or deleted). */
  get(id: CanonicalId): string | null {
    const name = this.byId.get(id);
    return name === undefined ? null : name;
  }

  /** The IDs of the collections that have a name here, in canonical-ID order. */
  get ids(): ReadonlySet<CanonicalId> {
    return new Set(this.byId.keys());
  }

  toString(): string {
    return `CollectionNames(${this.byId.size})`;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// schedule/FilmCollections.kt
// ---------------------------------------------------------------------------------------------------------------

/**
 * Which collection each film plays under (docs/rules-format.md, "Groups"): a side input to the day build, so
 * `ScheduleItem` stays as it is. A film in several of the collections a channel names is already resolved to the one
 * with the smallest collection ID; a film in none is not in the map.
 */
export class FilmCollections {
  private readonly byFilm: ReadonlyMap<CanonicalId, CanonicalId>;

  private constructor(byFilm: ReadonlyMap<CanonicalId, CanonicalId>) {
    this.byFilm = byFilm;
  }

  static of(map: ReadonlyMap<CanonicalId, CanonicalId>): FilmCollections {
    return new FilmCollections(map);
  }

  /** The collection `film` plays under, or null when it is a group of one. */
  get(film: CanonicalId): CanonicalId | null {
    const collection = this.byFilm.get(film);
    return collection === undefined ? null : collection;
  }

  get isEmpty(): boolean {
    return this.byFilm.size === 0;
  }

  /** The (film, collection) pairs ascending by film ID, whatever order the map was built in. */
  get entries(): readonly (readonly [CanonicalId, CanonicalId])[] {
    const pairs = [...this.byFilm.entries()].sort((a, b) =>
      compareIds(a[0], b[0]),
    );
    return pairs.map(([film, collection]) => [film, collection] as const);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// schedule/ScheduleItem.kt
// ---------------------------------------------------------------------------------------------------------------

/** What a scheduled item is. Only movies and episodes are items (docs/rules-format.md, "Items and the pool"). */
export const SCHEDULE_ITEM_KINDS = ["Movie", "Episode"] as const;

export type ScheduleItemKind = (typeof SCHEDULE_ITEM_KINDS)[number];

/** What is wrong with a [ScheduleItem]'s fields: the checks its `init` makes, named. */
export const SCHEDULE_ITEM_PROBLEMS = [
  "PremiereDateMalformed",
  "ProductionYearOutOfRange",
  "SeasonNegative",
  "EpisodeNegative",
  "MovieHasSeriesData",
] as const;

export type ScheduleItemProblem = (typeof SCHEDULE_ITEM_PROBLEMS)[number];

/** The reason a [ScheduleItemProblem] carries, as the Kotlin enum spells it. */
export const SCHEDULE_ITEM_PROBLEM_MESSAGES: Readonly<
  Record<ScheduleItemProblem, string>
> = {
  PremiereDateMalformed:
    "A premiere date is YYYY-MM-DD, with a year from 0001 to 9999",
  ProductionYearOutOfRange: "A production year is 1 to 9999",
  SeasonNegative: "A season number is not negative",
  EpisodeNegative: "An episode number is not negative",
  MovieHasSeriesData: "A movie has no series, season or episode number",
};

/**
 * One item offered to the scheduler. All times are milliseconds since 1970-01-01T00:00:00Z.
 *
 * `runtimeMs` is the runtime; the pool leaves out an item with no runtime or one longer than the epoch.
 * `createdAtMs` is the server's creation time. `deletedAtMs` is the client's first observation that the item is gone,
 * or null while it is present. `premiereDate` is the premiere (air) date as a UTC calendar date `YYYY-MM-DD`, compared
 * as text, or null. `seriesId` is the series of an episode, the group a chronological order keeps together.
 */
export interface ScheduleItem {
  readonly id: CanonicalId;
  readonly kind: ScheduleItemKind;
  readonly runtimeMs: bigint;
  readonly createdAtMs: bigint;
  readonly deletedAtMs: bigint | null;
  readonly premiereDate: string | null;
  readonly productionYear: number | null;
  readonly seriesId: CanonicalId | null;
  readonly seasonNumber: number | null;
  readonly episodeNumber: number | null;
}

const MAX_YEAR = 9999;

const DATE = /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;

function validDate(text: string): boolean {
  return DATE.test(text) && !text.startsWith("0000-");
}

function isNegative(value: number | null): boolean {
  return value !== null && value < 0;
}

/**
 * The first thing wrong with these fields, in the order the checks run, or null. It never throws: [checkScheduleItem]
 * reports it, and a caller that must not throw asks it first, so the rules live in one place.
 */
export function scheduleItemProblem(
  kind: ScheduleItemKind,
  premiereDate: string | null,
  productionYear: number | null,
  seriesId: CanonicalId | null,
  seasonNumber: number | null,
  episodeNumber: number | null,
): ScheduleItemProblem | null {
  if (premiereDate !== null && !validDate(premiereDate))
    return "PremiereDateMalformed";
  if (
    productionYear !== null &&
    (productionYear < 1 || productionYear > MAX_YEAR)
  ) {
    return "ProductionYearOutOfRange";
  }
  if (isNegative(seasonNumber)) return "SeasonNegative";
  if (isNegative(episodeNumber)) return "EpisodeNegative";
  if (
    kind === "Movie" &&
    (seriesId !== null || seasonNumber !== null || episodeNumber !== null)
  ) {
    return "MovieHasSeriesData";
  }
  return null;
}

/** Throws [ModelError] with [scheduleItemProblem]'s reason when the item's fields are not one of the scheduler's. */
export function checkScheduleItem(item: ScheduleItem): void {
  const found = scheduleItemProblem(
    item.kind,
    item.premiereDate,
    item.productionYear,
    item.seriesId,
    item.seasonNumber,
    item.episodeNumber,
  );
  if (found !== null)
    throw new ModelError(SCHEDULE_ITEM_PROBLEM_MESSAGES[found]);
}

/**
 * The group a chronological order keeps together: the series of an episode, or the item's own ID for a movie and for an
 * episode with no series (a group of one).
 */
export function scheduleItemGroupId(item: ScheduleItem): CanonicalId {
  return item.seriesId === null ? item.id : item.seriesId;
}

// ---------------------------------------------------------------------------------------------------------------
// schedule/PlayLimits.kt: the RuntimeFilter of `filters.runtime` only
// ---------------------------------------------------------------------------------------------------------------

/**
 * The runtime windows of `filters.runtime` in milliseconds: an item airs only inside the general window (`minMs`,
 * `maxMs`) and inside the window of its own kind (`episodeMinMs`, `episodeMaxMs` for episodes, `movieMinMs`,
 * `movieMaxMs` for films), when there is one. At least one bound is set somewhere, each is at least 1, and a minimum is
 * not above its maximum. The Kotlin defaults are null for every bound.
 */
export interface RuntimeFilter {
  readonly minMs: bigint | null;
  readonly maxMs: bigint | null;
  readonly episodeMinMs: bigint | null;
  readonly episodeMaxMs: bigint | null;
  readonly movieMinMs: bigint | null;
  readonly movieMaxMs: bigint | null;
}

/** Throws [ModelError] with the reason the Kotlin `init` would give when the bound is not one a filter may have. */
export function checkRuntimeFilter(filter: RuntimeFilter): void {
  if (
    filter.minMs === null &&
    filter.maxMs === null &&
    filter.episodeMinMs === null &&
    filter.episodeMaxMs === null &&
    filter.movieMinMs === null &&
    filter.movieMaxMs === null
  ) {
    throw new ModelError("A runtime filter needs a bound");
  }
  requireWindow(filter.minMs, filter.maxMs);
  requireWindow(filter.episodeMinMs, filter.episodeMaxMs);
  requireWindow(filter.movieMinMs, filter.movieMaxMs);
}

function requireWindow(min: bigint | null, max: bigint | null): void {
  if (min !== null && min < 1n)
    throw new ModelError("The minimum runtime is at least 1 ms");
  if (max !== null && max < 1n)
    throw new ModelError("The maximum runtime is at least 1 ms");
  if (min !== null && max !== null && min > max) {
    throw new ModelError("The minimum runtime is not above the maximum");
  }
}

/** True when `runtimeMs` is inside the general window and the window of `kind`; a missing bound is open. */
export function runtimeFilterAdmits(
  filter: RuntimeFilter,
  runtimeMs: bigint,
  kind: ScheduleItemKind,
): boolean {
  const ofKind =
    kind === "Episode"
      ? within(runtimeMs, filter.episodeMinMs, filter.episodeMaxMs)
      : within(runtimeMs, filter.movieMinMs, filter.movieMaxMs);
  return within(runtimeMs, filter.minMs, filter.maxMs) && ofKind;
}

function within(
  runtimeMs: bigint,
  min: bigint | null,
  max: bigint | null,
): boolean {
  return (
    (min === null || runtimeMs >= min) && (max === null || runtimeMs <= max)
  );
}

// ---------------------------------------------------------------------------------------------------------------
// RuleSnapshot.kt
// ---------------------------------------------------------------------------------------------------------------

/**
 * The rule engine's whole input for one day, as this device held its library before a cut-off: the items, the series
 * they belong to and the collections, in one plain value (docs/rules-format, rule 5, the *library snapshot*). Nothing
 * in it is read again later, so one read gives one state.
 *
 * `cutoffMs` is the cut-off the snapshot was taken at, in milliseconds since 1970-01-01T00:00:00Z: the cut-off rounded
 * up to a whole millisecond. It is exclusive: a version first seen at `seenFromMs < cutoffMs` is held, and one seen at
 * exactly `cutoffMs` is not. `libraries` is the set of libraries the items were selected from. `items` are the usable
 * items, in canonical-ID order; the evaluator iterates them and nothing else. `series` and `collections` are lookups
 * only, and carry no order meaning. `collectionsSynced` is false until a full pass over the account's collections has
 * succeeded.
 *
 * It holds names: the name of an item, a series and a collection as this device held it before the cut-off, so a rename
 * is a change of the day's input. A name is stored text a person typed: it is never folded into a `NameFolds`, never
 * logged, and null when this device did not hold one.
 */
export interface RuleSnapshot {
  readonly cutoffMs: bigint;
  readonly libraries: ReadonlySet<CanonicalId>;
  readonly items: readonly RuleItem[];
  readonly series: ReadonlyMap<CanonicalId, RuleSeries>;
  readonly collections: ReadonlyMap<CanonicalId, RuleCollection>;
  readonly collectionsSynced: boolean;
}

/**
 * One item of a [RuleSnapshot]: the scheduler's `item`, composed rather than copied, with what the rules read beside
 * it. `officialRating` is as stored: null, `""` and `" "` are three values. `genres`, `tags` and `studios` keep the
 * server's order; `studios` is empty until the library holds them. `name` is the item's name as stored, never folded,
 * and null when this device did not hold one.
 */
export interface RuleItem {
  readonly item: ScheduleItem;
  readonly libraryId: CanonicalId;
  readonly seasonId: CanonicalId | null;
  readonly officialRating: string | null;
  readonly genres: readonly string[];
  readonly tags: readonly string[];
  readonly studios: readonly string[];
  readonly name: string | null;
  /** As `RuleSeries.providerIds`, when the item has any: how a re-added item is known again (`reIdMatch`). Never logged. */
  readonly providerIds?: ReadonlyMap<string, string>;
}

/**
 * A series as held before the cut-off, with the fields a rule reads. `officialRating` is as stored. `name` is the
 * series name as stored, never folded, and null when this device did not hold one.
 */
export interface RuleSeries {
  readonly id: CanonicalId;
  readonly officialRating: string | null;
  readonly genres: readonly string[];
  readonly tags: readonly string[];
  readonly studios: readonly string[];
  readonly name: string | null;
  /**
   * Its ids at outside databases as `SeriesInfo` cleaned them (keys lower case: `imdb`, `tmdb`, `tvdb`; see
   * `PROVIDER_ID_KEYS_ENGINE`). Only the kid hold's hand-kept list reads them (ADR-0029), and this code never logs them
   * (a snapshot is not a diagnostic: keep it out of one).
   */
  readonly providerIds: ReadonlyMap<string, string>;
}

/**
 * A collection as held before the cut-off: its members by kind. A member is an ID and may be outside the selected
 * libraries. The sets carry no order meaning. `name` is the collection name as stored, never folded.
 */
export interface RuleCollection {
  readonly id: CanonicalId;
  readonly movies: ReadonlySet<CanonicalId>;
  readonly episodes: ReadonlySet<CanonicalId>;
  readonly series: ReadonlySet<CanonicalId>;
  readonly seasons: ReadonlySet<CanonicalId>;
  readonly name: string | null;
}

// The folded names of an item or a series are worked out on first use and kept, as the Kotlin `@Volatile` caches do, so
// `primeFolds` can hand one snapshot's shared folds to every item of it.
const itemFoldedGenres = new WeakMap<RuleItem, readonly string[]>();
const itemFoldedTags = new WeakMap<RuleItem, readonly string[]>();
const itemFoldedStudios = new WeakMap<RuleItem, readonly string[]>();
const itemFoldedStudios2 = new WeakMap<RuleItem, readonly string[]>();

const seriesFoldedGenres = new WeakMap<RuleSeries, readonly string[]>();
const seriesFoldedTags = new WeakMap<RuleSeries, readonly string[]>();
const seriesFoldedStudios = new WeakMap<RuleSeries, readonly string[]>();
const seriesFoldedStudios2 = new WeakMap<RuleSeries, readonly string[]>();

/** `genres` folded (`foldNameAscii`) in order, worked out on first use and kept: a rule match reads this. */
export function ruleItemFoldedGenres(item: RuleItem): readonly string[] {
  const held = itemFoldedGenres.get(item);
  if (held !== undefined) return held;
  const folded = foldNames(item.genres);
  itemFoldedGenres.set(item, folded);
  return folded;
}

/** `tags` folded, as [ruleItemFoldedGenres]. */
export function ruleItemFoldedTags(item: RuleItem): readonly string[] {
  const held = itemFoldedTags.get(item);
  if (held !== undefined) return held;
  const folded = foldNames(item.tags);
  itemFoldedTags.set(item, folded);
  return folded;
}

/** `studios` cleaned (`cleanStudioName`) and folded, as [ruleItemFoldedGenres]. */
export function ruleItemFoldedStudios(item: RuleItem): readonly string[] {
  const held = itemFoldedStudios.get(item);
  if (held !== undefined) return held;
  const folded = foldStudioNames(item.studios);
  itemFoldedStudios.set(item, folded);
  return folded;
}

/** `studios` through studio fold 2 (`studioKey2`, ADR-0026), a name whose key is empty dropped. The holds match by these. */
export function ruleItemFoldedStudios2(item: RuleItem): readonly string[] {
  const held = itemFoldedStudios2.get(item);
  if (held !== undefined) return held;
  const keys = studioKeys2(item.studios);
  itemFoldedStudios2.set(item, keys);
  return keys;
}

/** Whether one of the item's studios has an empty studio fold 2 key (ADR-0026, the empty-key rule). */
export function ruleItemHasEmptyStudioKey2(item: RuleItem): boolean {
  return ruleItemFoldedStudios2(item).length < item.studios.length;
}

/** Sets the item's folded genres, tags and studios (fold 1 and fold 2) from `folds`, shared with the rest of the snapshot. */
export function primeRuleItemFolds(item: RuleItem, folds: NameFolds): void {
  itemFoldedGenres.set(item, folds.of(item.genres));
  itemFoldedTags.set(item, folds.of(item.tags));
  itemFoldedStudios.set(item, folds.ofStudios(item.studios));
  itemFoldedStudios2.set(item, folds.ofStudios2(item.studios));
}

/** `genres` folded (`foldNameAscii`) in order, worked out on first use and kept. */
export function ruleSeriesFoldedGenres(series: RuleSeries): readonly string[] {
  const held = seriesFoldedGenres.get(series);
  if (held !== undefined) return held;
  const folded = foldNames(series.genres);
  seriesFoldedGenres.set(series, folded);
  return folded;
}

/** `tags` folded, as [ruleSeriesFoldedGenres]. */
export function ruleSeriesFoldedTags(series: RuleSeries): readonly string[] {
  const held = seriesFoldedTags.get(series);
  if (held !== undefined) return held;
  const folded = foldNames(series.tags);
  seriesFoldedTags.set(series, folded);
  return folded;
}

/** `studios` cleaned (`cleanStudioName`) and folded, as [ruleSeriesFoldedGenres]. */
export function ruleSeriesFoldedStudios(series: RuleSeries): readonly string[] {
  const held = seriesFoldedStudios.get(series);
  if (held !== undefined) return held;
  const folded = foldStudioNames(series.studios);
  seriesFoldedStudios.set(series, folded);
  return folded;
}

/** `studios` through studio fold 2, as [ruleItemFoldedStudios2]. */
export function ruleSeriesFoldedStudios2(
  series: RuleSeries,
): readonly string[] {
  const held = seriesFoldedStudios2.get(series);
  if (held !== undefined) return held;
  const keys = studioKeys2(series.studios);
  seriesFoldedStudios2.set(series, keys);
  return keys;
}

/** Whether one of the series' studios has an empty studio fold 2 key (ADR-0026, the empty-key rule). */
export function ruleSeriesHasEmptyStudioKey2(series: RuleSeries): boolean {
  return ruleSeriesFoldedStudios2(series).length < series.studios.length;
}

/** Sets the series' folded genres, tags and studios (fold 1 and fold 2) from `folds`, shared with the rest of the snapshot. */
export function primeRuleSeriesFolds(
  series: RuleSeries,
  folds: NameFolds,
): void {
  seriesFoldedGenres.set(series, folds.of(series.genres));
  seriesFoldedTags.set(series, folds.of(series.tags));
  seriesFoldedStudios.set(series, folds.ofStudios(series.studios));
  seriesFoldedStudios2.set(series, folds.ofStudios2(series.studios));
}

// The Kotlin `toString` overrides: they show a name as `<name>`, never as itself, so it cannot reach a log.

function textOf(value: string | number | bigint | null): string {
  return value === null ? "null" : String(value);
}

function listText(values: readonly string[]): string {
  return `[${values.join(", ")}]`;
}

function setText(values: ReadonlySet<CanonicalId>): string {
  return `[${[...values].join(", ")}]`;
}

/** `ScheduleItem`'s data-class text, for the strings below. */
export function scheduleItemToString(item: ScheduleItem): string {
  return (
    `ScheduleItem(id=${item.id}, kind=${item.kind}, runtimeMs=${textOf(item.runtimeMs)}, ` +
    `createdAtMs=${textOf(item.createdAtMs)}, deletedAtMs=${textOf(item.deletedAtMs)}, ` +
    `premiereDate=${textOf(item.premiereDate)}, productionYear=${textOf(item.productionYear)}, ` +
    `seriesId=${textOf(item.seriesId)}, seasonNumber=${textOf(item.seasonNumber)}, ` +
    `episodeNumber=${textOf(item.episodeNumber)})`
  );
}

/** [RuleItem] as text, with its name as `<name>`. */
export function ruleItemToString(value: RuleItem): string {
  const name = value.name === null ? "null" : "<name>";
  return (
    `RuleItem(item=${scheduleItemToString(value.item)}, libraryId=${value.libraryId}, ` +
    `seasonId=${textOf(value.seasonId)}, officialRating=${textOf(value.officialRating)}, ` +
    `genres=${listText(value.genres)}, tags=${listText(value.tags)}, ` +
    `studios=${listText(value.studios)}, name=${name})`
  );
}

/** [RuleSeries] as text, with its name as `<name>`. */
export function ruleSeriesToString(value: RuleSeries): string {
  const name = value.name === null ? "null" : "<name>";
  return (
    `RuleSeries(id=${value.id}, officialRating=${textOf(value.officialRating)}, ` +
    `genres=${listText(value.genres)}, tags=${listText(value.tags)}, ` +
    `studios=${listText(value.studios)}, name=${name})`
  );
}

/** [RuleCollection] as text, with its name as `<name>`. */
export function ruleCollectionToString(value: RuleCollection): string {
  const name = value.name === null ? "null" : "<name>";
  return (
    `RuleCollection(id=${value.id}, movies=${setText(value.movies)}, episodes=${setText(value.episodes)}, ` +
    `series=${setText(value.series)}, seasons=${setText(value.seasons)}, name=${name})`
  );
}
