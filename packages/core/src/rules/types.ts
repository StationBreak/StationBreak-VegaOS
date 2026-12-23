// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { JsonObject } from "./strictJson";
import type { OrderingMode } from "./vocabulary";
import {
  RULES_LIMITS,
  RULES_VOCABULARY,
  RulesTypeError,
  requireFreeExtras,
  requireText,
  topLevel,
} from "./vocabulary";
import { CURATED_ACROSS_DAYS } from "./curatedAcrossDays";
import { FAIR_WALK } from "./fairWalk";
import { SPREAD_DAY_END } from "./spreadDayEnd";
import { STUDIO_FOLD_2_GATE } from "./studioFold2Gate";

/**
 * The rules types of format versions 1 to 4, translated from the Kotlin `ChannelRules.kt`, `Source.kt` and
 * `Filters.kt`.
 *
 * A Kotlin `data class` is a `readonly` interface here, and its `init { require(...) }` block is a `checkX` function
 * that throws a `RulesTypeError` with the same reason string. Kotlin computed properties (`effective…`,
 * `orderingMode`, `requiredVersion`, `isEmpty` and the like) are pure functions taking the object. Nothing here writes
 * or normalises a file: only the types, their checks and the computed values.
 */

/** No unknown fields. */
export const NO_EXTRAS: JsonObject = new Map();

/* ---------------------------------------------------------------------------------------------------------------- */
/* Source.kt                                                                                                        */
/* ---------------------------------------------------------------------------------------------------------------- */

/** Every item in the library with this ID. */
export interface SourceLibrary {
  readonly kind: "library";
  readonly id: string;
  readonly extras: JsonObject;
}

/** Every item with a genre of this name. */
export interface SourceGenre {
  readonly kind: "genre";
  readonly name: string;
  readonly extras: JsonObject;
}

/** Every item in the collection with this ID. */
export interface SourceCollection {
  readonly kind: "collection";
  readonly id: string;
  readonly extras: JsonObject;
}

/** Every item with a tag of this name. */
export interface SourceTag {
  readonly kind: "tag";
  readonly name: string;
  readonly extras: JsonObject;
}

/** Every item whose production year is from `from` to `to`, both included. */
export interface SourceYearRange {
  readonly kind: "yearRange";
  readonly from: number;
  readonly to: number;
  readonly extras: JsonObject;
}

/** Every episode of the series with this ID. */
export interface SourceSeries {
  readonly kind: "series";
  readonly id: string;
  readonly extras: JsonObject;
}

/**
 * Version 3: every item one of whose studios, or (an episode) its series' studios, equals `name` under the studio
 * fold.
 */
export interface SourceStudio {
  readonly kind: "studio";
  readonly name: string;
  readonly extras: JsonObject;
}

/** Version 2: the one movie or episode with this ID. An ID that is anything else matches nothing. */
export interface SourceItem {
  readonly kind: "item";
  readonly id: string;
  readonly extras: JsonObject;
}

/** One source or exclusion, or a filler source. */
export type Source =
  | SourceLibrary
  | SourceGenre
  | SourceCollection
  | SourceTag
  | SourceYearRange
  | SourceSeries
  | SourceStudio
  | SourceItem;

/** The kinds of source, as `kind` names them. */
export type SourceKind = Source["kind"];

const SOURCE_ID_FIELDS: ReadonlySet<string> = new Set(["type", "id"]);
const SOURCE_NAME_FIELDS: ReadonlySet<string> = new Set(["type", "name"]);
const SOURCE_YEAR_FIELDS: ReadonlySet<string> = new Set(["type", "from", "to"]);

/** Fails unless `source` is one the file may hold. */
export function checkSource(source: Source): void {
  switch (source.kind) {
    case "library":
    case "collection":
    case "series":
    case "item":
      requireFreeExtras(source.extras, SOURCE_ID_FIELDS);
      return;
    case "genre":
    case "tag":
    case "studio":
      requireText(source.name, RULES_LIMITS.MAX_TEXT_CODE_POINTS, "A name");
      requireFreeExtras(source.extras, SOURCE_NAME_FIELDS);
      return;
    case "yearRange":
      if (
        source.from < RULES_VOCABULARY.MIN_YEAR ||
        source.from > RULES_VOCABULARY.MAX_YEAR
      ) {
        throw new RulesTypeError("A year is from 1 to 9999");
      }
      if (source.to < source.from || source.to > RULES_VOCABULARY.MAX_YEAR) {
        throw new RulesTypeError(
          "The last year must be from the first year to 9999",
        );
      }
      requireFreeExtras(source.extras, SOURCE_YEAR_FIELDS);
      return;
  }
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* ChannelRules.kt: Ordering and OrderingCaps                                                                        */
/* ---------------------------------------------------------------------------------------------------------------- */

/** The default of `ordering.caps.series`. */
export const DEFAULT_SERIES_CAP = 3;

/** The default of `ordering.caps.film`. */
export const DEFAULT_FILM_CAP = 1;

/** The `ordering.caps` object of version 2. A part the file leaves out is `null` here. */
export interface OrderingCaps {
  readonly series: number | null;
  readonly film: number | null;
  readonly extras: JsonObject;
}

/** The most episodes of one show in a row: 3 when the file does not say. */
export function effectiveSeries(caps: OrderingCaps): number {
  return caps.series ?? DEFAULT_SERIES_CAP;
}

/** The most films of one collection in a row: 1 when the file does not say. */
export function effectiveFilm(caps: OrderingCaps): number {
  return caps.film ?? DEFAULT_FILM_CAP;
}

/** Fails unless `caps` is one the file may hold. */
export function checkOrderingCaps(caps: OrderingCaps): void {
  const series = caps.series;
  if (
    series !== null &&
    (series < RULES_VOCABULARY.MIN_CAP || series > RULES_VOCABULARY.MAX_CAP)
  ) {
    throw new RulesTypeError("A series cap is 1 to 10");
  }
  const film = caps.film;
  if (
    film !== null &&
    (film < RULES_VOCABULARY.MIN_CAP || film > RULES_VOCABULARY.MAX_CAP)
  ) {
    throw new RulesTypeError("A film cap is 1 to 10");
  }
  requireFreeExtras(caps.extras, RULES_VOCABULARY.CAPS);
}

/**
 * The `ordering` object. `caps` is a version 2 field, and `repeatGapMinutes` and `pairUpToMinutes` are version 3
 * fields; in an older file those names are among the `extras`, which `checkChannelRules` checks against the file's
 * version. The two tunables are read by `curated` and ignored, but checked, with any other mode.
 */
export interface Ordering {
  readonly mode: OrderingMode;
  readonly caps: OrderingCaps | null;
  readonly repeatGapMinutes: number | null;
  readonly pairUpToMinutes: number | null;
  readonly extras: JsonObject;
}

/** The shortest time before a title or franchise may air again under `curated`: 180 when the file does not say. */
export function effectiveRepeatGapMinutes(ordering: Ordering): number {
  return (
    ordering.repeatGapMinutes ?? RULES_VOCABULARY.DEFAULT_REPEAT_GAP_MINUTES
  );
}

/** The longest episode that is paired with the next under `curated`: 35 when the file does not say. */
export function effectivePairUpToMinutes(ordering: Ordering): number {
  return ordering.pairUpToMinutes ?? RULES_VOCABULARY.DEFAULT_PAIR_UP_MINUTES;
}

/** Fails unless `ordering` is one the file may hold, whatever the file's version. */
export function checkOrdering(ordering: Ordering): void {
  if (ordering.caps !== null) {
    checkOrderingCaps(ordering.caps);
  }
  requireFreeExtras(ordering.extras, RULES_VOCABULARY.ORDERING_V1);
  if (ordering.caps !== null && ordering.extras.has("caps")) {
    throw new RulesTypeError(
      "An unknown field cannot reuse the known field name 'caps'",
    );
  }
  if (ordering.mode === "curated" && ordering.caps !== null) {
    throw new RulesTypeError("The curated order has no caps");
  }
  const gap = ordering.repeatGapMinutes;
  if (
    gap !== null &&
    (gap < 0 || gap > RULES_VOCABULARY.MAX_REPEAT_GAP_MINUTES)
  ) {
    throw new RulesTypeError("The repeat gap is 0 to 1440 minutes");
  }
  const pairUp = ordering.pairUpToMinutes;
  if (
    pairUp !== null &&
    (pairUp < RULES_VOCABULARY.MIN_PAIR_UP_MINUTES ||
      pairUp > RULES_VOCABULARY.MAX_PAIR_UP_MINUTES)
  ) {
    throw new RulesTypeError("The pair-up length is 1 to 1440 minutes");
  }
  if (
    ordering.repeatGapMinutes !== null &&
    ordering.extras.has("repeatGapMinutes")
  ) {
    throw new RulesTypeError(
      "An unknown field cannot reuse the known field name 'repeatGapMinutes'",
    );
  }
  if (
    ordering.pairUpToMinutes !== null &&
    ordering.extras.has("pairUpToMinutes")
  ) {
    throw new RulesTypeError(
      "An unknown field cannot reuse the known field name 'pairUpToMinutes'",
    );
  }
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* ChannelRules.kt: Timing and BroadcastDay                                                                          */
/* ---------------------------------------------------------------------------------------------------------------- */

/** The default of `timing.minRuntimeSeconds`. */
export const DEFAULT_MIN_RUNTIME_SECONDS = 60;

const DEFAULT_BLOCK_LENGTH = 1;
const DEFAULT_ALIGN_TO_GRID = true;
const DEFAULT_EPOCH_HOURS = 24;
const DEFAULT_GRACE_HOURS = 6;
const DEFAULT_GRID_MINUTES = 30;
const DEFAULT_START = "06:00";

/** The `timing.broadcastDay` object. `utcOffsetMinutes` has no default. */
export interface BroadcastDay {
  readonly utcOffsetMinutes: number;
  readonly start: string | null;
  readonly extras: JsonObject;
}

/** The start of the day: 06:00 when the file does not say. */
export function effectiveStart(day: BroadcastDay): string {
  return day.start ?? DEFAULT_START;
}

/** Fails unless `day` is one the file may hold. */
export function checkBroadcastDay(day: BroadcastDay): void {
  const offset = day.utcOffsetMinutes;
  if (
    offset < RULES_VOCABULARY.MIN_OFFSET ||
    offset > RULES_VOCABULARY.MAX_OFFSET
  ) {
    throw new RulesTypeError("The offset is out of range");
  }
  if (offset % RULES_VOCABULARY.OFFSET_STEP !== 0) {
    throw new RulesTypeError("The offset is a multiple of 15 minutes");
  }
  if (day.start !== null && !RULES_VOCABULARY.START_TIME.test(day.start)) {
    throw new RulesTypeError("The start is HH:MM on a half hour");
  }
  requireFreeExtras(day.extras, RULES_VOCABULARY.BROADCAST_DAY);
}

/** The `timing` object. */
export interface Timing {
  readonly blockLength: number | null;
  readonly alignToGrid: boolean | null;
  readonly epochHours: number | null;
  readonly graceHours: number | null;
  readonly gridMinutes: number | null;
  readonly minRuntimeSeconds: number | null;
  readonly broadcastDay: BroadcastDay;
  readonly extras: JsonObject;
}

export function effectiveBlockLength(timing: Timing): number {
  return timing.blockLength ?? DEFAULT_BLOCK_LENGTH;
}

export function effectiveAlignToGrid(timing: Timing): boolean {
  return timing.alignToGrid ?? DEFAULT_ALIGN_TO_GRID;
}

export function effectiveEpochHours(timing: Timing): number {
  return timing.epochHours ?? DEFAULT_EPOCH_HOURS;
}

/** The grace window G in hours: how long before an epoch starts a new item must have been added to air in it. */
export function effectiveGraceHours(timing: Timing): number {
  return timing.graceHours ?? DEFAULT_GRACE_HOURS;
}

/** The shortest runtime, in seconds, that counts as a program; the pool leaves out anything shorter. */
export function effectiveMinRuntimeSeconds(timing: Timing): number {
  return timing.minRuntimeSeconds ?? DEFAULT_MIN_RUNTIME_SECONDS;
}

/** The grid spacing in minutes: 30 when the file does not say. */
export function effectiveGridMinutes(timing: Timing): number {
  return timing.gridMinutes ?? DEFAULT_GRID_MINUTES;
}

/** Fails unless `timing` is one the file may hold. */
export function checkTiming(timing: Timing): void {
  checkBroadcastDay(timing.broadcastDay);

  const blockLength = timing.blockLength;
  if (
    blockLength !== null &&
    (blockLength < 1 || blockLength > RULES_VOCABULARY.MAX_BLOCK_LENGTH)
  ) {
    throw new RulesTypeError("A block is 1 to 100 items");
  }
  const epochHours = timing.epochHours;
  if (epochHours !== null && !RULES_VOCABULARY.EPOCH_HOURS.has(epochHours)) {
    throw new RulesTypeError("An epoch length must divide 24");
  }
  const graceHours = timing.graceHours;
  if (
    graceHours !== null &&
    (graceHours < 0 || graceHours > RULES_VOCABULARY.MAX_GRACE_HOURS)
  ) {
    throw new RulesTypeError("Grace is 0 to 48 hours");
  }
  const minRuntimeSeconds = timing.minRuntimeSeconds;
  if (
    minRuntimeSeconds !== null &&
    (minRuntimeSeconds < 1 ||
      minRuntimeSeconds > RULES_VOCABULARY.MAX_MIN_RUNTIME_SECONDS)
  ) {
    throw new RulesTypeError("The minimum runtime is 1 to 3600 seconds");
  }
  const gridMinutes = timing.gridMinutes;
  if (gridMinutes !== null && !RULES_VOCABULARY.GRID_MINUTES.has(gridMinutes)) {
    throw new RulesTypeError("The grid is 15, 30 or 60 minutes");
  }
  if (
    effectiveGridMinutes(timing) === RULES_VOCABULARY.HOURLY_GRID &&
    !effectiveStart(timing.broadcastDay).endsWith(":00")
  ) {
    throw new RulesTypeError("With an hourly grid the day starts on the hour");
  }
  requireFreeExtras(timing.extras, RULES_VOCABULARY.TIMING);
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* ChannelRules.kt: FillerMode and Filler                                                                            */
/* ---------------------------------------------------------------------------------------------------------------- */

/** The filler modes of version 1, with the file's exact names. Only `none` is scheduled by a version 1 reader. */
export const FILLER_MODES = ["none", "padToGrid", "betweenEveryN"] as const;

export type FillerMode = (typeof FILLER_MODES)[number];

/** The `wireName` of each mode. */
export const FILLER_MODE_WIRE_NAME: Readonly<Record<FillerMode, string>> =
  Object.freeze({
    none: "none",
    padToGrid: "padToGrid",
    betweenEveryN: "betweenEveryN",
  });

/** The mode a wire name stands for, or null when no mode uses it. */
export const FILLER_MODE_FROM_WIRE_NAME: ReadonlyMap<string, FillerMode> =
  new Map(
    FILLER_MODES.map((mode): readonly [string, FillerMode] => [
      FILLER_MODE_WIRE_NAME[mode],
      mode,
    ]),
  );

export function fillerModeFromWireName(name: string): FillerMode | null {
  return FILLER_MODE_FROM_WIRE_NAME.get(name) ?? null;
}

/** The `filler` object. `source` is a library, collection or tag source. */
export interface Filler {
  readonly mode: FillerMode;
  readonly every: number | null;
  readonly source: Source | null;
  readonly extras: JsonObject;
}

function isFillerSource(source: Source): boolean {
  return (
    source.kind === "library" ||
    source.kind === "collection" ||
    source.kind === "tag"
  );
}

/** Fails unless `filler` is one the file may hold. */
export function checkFiller(filler: Filler): void {
  if (filler.source !== null) {
    checkSource(filler.source);
  }
  const every = filler.every;
  if (every !== null && (every < 1 || every > RULES_VOCABULARY.MAX_EVERY)) {
    throw new RulesTypeError("Every is 1 to 1000");
  }
  if (filler.mode === "betweenEveryN" && every === null) {
    throw new RulesTypeError("betweenEveryN needs every");
  }
  if (filler.mode !== "none" && filler.source === null) {
    throw new RulesTypeError("A filler mode other than none needs a source");
  }
  if (filler.source !== null && !isFillerSource(filler.source)) {
    throw new RulesTypeError(
      "Filler comes from a library, a collection or a tag",
    );
  }
  requireFreeExtras(filler.extras, RULES_VOCABULARY.FILLER);
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* Filters.kt                                                                                                        */
/* ---------------------------------------------------------------------------------------------------------------- */

/** The kinds of item `filters.kind` can pick, with the file's exact names. */
export const FILTER_KINDS = ["movie", "episode"] as const;

export type FilterKind = (typeof FILTER_KINDS)[number];

/** The `wireName` of each kind. */
export const FILTER_KIND_WIRE_NAME: Readonly<Record<FilterKind, string>> =
  Object.freeze({
    movie: "movie",
    episode: "episode",
  });

/** The kind a wire name stands for, or null when no kind uses it. */
export const FILTER_KIND_FROM_WIRE_NAME: ReadonlyMap<string, FilterKind> =
  new Map(
    FILTER_KINDS.map((kind): readonly [string, FilterKind] => [
      FILTER_KIND_WIRE_NAME[kind],
      kind,
    ]),
  );

export function filterKindFromWireName(name: string): FilterKind | null {
  return FILTER_KIND_FROM_WIRE_NAME.get(name) ?? null;
}

/**
 * The `filters` object of format versions 2 and 3. Every part is optional, and a part that is present must pass for
 * an item to stay in the pool. `years` and `runtime` are objects in the file, so each of their pairs is set together;
 * `yearsExtras` and `runtimeExtras` keep the fields those two objects do not know.
 *
 * Version 3 adds `tags`, `studios`, `notGenres` and a runtime window for each kind of item: `runtime.episode` and
 * `runtime.movie`, whose own unknown fields are in `episodeRuntimeExtras` and `movieRuntimeExtras`. In a version 2
 * file those names are unknown fields, so they are in the `extras` and are not these properties.
 */
export interface Filters {
  readonly genres: readonly string[] | null;
  readonly yearFrom: number | null;
  readonly yearTo: number | null;
  readonly minRuntimeMinutes: number | null;
  readonly maxRuntimeMinutes: number | null;
  readonly kind: FilterKind | null;
  readonly extras: JsonObject;
  readonly yearsExtras: JsonObject;
  readonly runtimeExtras: JsonObject;
  readonly tags: readonly string[] | null;
  readonly studios: readonly string[] | null;
  readonly notGenres: readonly string[] | null;
  readonly episodeMinRuntimeMinutes: number | null;
  readonly episodeMaxRuntimeMinutes: number | null;
  readonly movieMinRuntimeMinutes: number | null;
  readonly movieMaxRuntimeMinutes: number | null;
  readonly episodeRuntimeExtras: JsonObject;
  readonly movieRuntimeExtras: JsonObject;
}

function hasRuntimeWindow(filters: Filters): boolean {
  return (
    filters.minRuntimeMinutes !== null || filters.maxRuntimeMinutes !== null
  );
}

function hasEpisodeRuntimeWindow(filters: Filters): boolean {
  return (
    filters.episodeMinRuntimeMinutes !== null ||
    filters.episodeMaxRuntimeMinutes !== null
  );
}

function hasMovieRuntimeWindow(filters: Filters): boolean {
  return (
    filters.movieMinRuntimeMinutes !== null ||
    filters.movieMaxRuntimeMinutes !== null
  );
}

/** True when a runtime window for one kind of item is set (version 3). */
export function filtersHasKindRuntime(filters: Filters): boolean {
  return hasEpisodeRuntimeWindow(filters) || hasMovieRuntimeWindow(filters);
}

/** True when the `runtime` object is written: a general window or a window for a kind. */
export function filtersHasAnyRuntime(filters: Filters): boolean {
  return (
    hasRuntimeWindow(filters) ||
    hasEpisodeRuntimeWindow(filters) ||
    hasMovieRuntimeWindow(filters)
  );
}

/** True when a part of format version 3 is set: the file must say 3. */
export function filtersUsesVersion3(filters: Filters): boolean {
  return (
    filters.tags !== null ||
    filters.studios !== null ||
    filters.notGenres !== null ||
    hasEpisodeRuntimeWindow(filters) ||
    hasMovieRuntimeWindow(filters)
  );
}

/** True when no part is set: the object changes nothing. */
export function filtersIsEmpty(filters: Filters): boolean {
  return (
    filters.genres === null &&
    filters.yearFrom === null &&
    !filtersHasAnyRuntime(filters) &&
    filters.kind === null &&
    !filtersUsesVersion3(filters)
  );
}

function requireWindow(min: number | null, max: number | null): void {
  const minutes = RULES_VOCABULARY.MAX_RUNTIME_MINUTES;
  if (min !== null && (min < 1 || min > minutes)) {
    throw new RulesTypeError("A runtime bound is 1 to 1440 minutes");
  }
  if (max !== null && (max < 1 || max > minutes)) {
    throw new RulesTypeError("A runtime bound is 1 to 1440 minutes");
  }
  if (min !== null && max !== null && min > max) {
    throw new RulesTypeError("The longest runtime is not below the shortest");
  }
}

function checkNameList(names: readonly string[] | null, what: string): void {
  if (names === null) {
    return;
  }
  if (names.length < 1 || names.length > RULES_LIMITS.MAX_LIST_ENTRIES) {
    throw new RulesTypeError("There are 1 to 256 names in a filter list");
  }
  for (const name of names) {
    requireText(name, RULES_LIMITS.MAX_TEXT_CODE_POINTS, `A ${what}`);
  }
}

// The version 3 names this object holds, which an unknown field must not reuse.
function usedFilterNames(filters: Filters): ReadonlySet<string> {
  const names = new Set<string>();
  if (filters.tags !== null) names.add("tags");
  if (filters.studios !== null) names.add("studios");
  if (filters.notGenres !== null) names.add("notGenres");
  return names;
}

function usedRuntimeNames(filters: Filters): ReadonlySet<string> {
  const names = new Set<string>();
  if (hasEpisodeRuntimeWindow(filters)) names.add("episode");
  if (hasMovieRuntimeWindow(filters)) names.add("movie");
  return names;
}

function withMore(
  base: ReadonlySet<string>,
  more: ReadonlySet<string>,
): ReadonlySet<string> {
  const next = new Set(base);
  for (const value of more) {
    next.add(value);
  }
  return next;
}

/** Fails unless `filters` is one the file may hold, whatever the file's version. */
export function checkFilters(filters: Filters): void {
  checkNameList(filters.genres, "genre");
  checkNameList(filters.tags, "tag");
  checkNameList(filters.studios, "studio");
  checkNameList(filters.notGenres, "genre");

  const yearFrom = filters.yearFrom;
  const yearTo = filters.yearTo;
  if ((yearFrom === null) !== (yearTo === null)) {
    throw new RulesTypeError("The years need both a first and a last");
  }
  if (yearFrom !== null && yearTo !== null) {
    if (
      yearFrom < RULES_VOCABULARY.MIN_YEAR ||
      yearFrom > RULES_VOCABULARY.MAX_YEAR
    ) {
      throw new RulesTypeError("A year is from 1 to 9999");
    }
    if (yearTo < yearFrom || yearTo > RULES_VOCABULARY.MAX_YEAR) {
      throw new RulesTypeError("The last year is from the first year to 9999");
    }
  }

  requireWindow(filters.minRuntimeMinutes, filters.maxRuntimeMinutes);
  requireWindow(
    filters.episodeMinRuntimeMinutes,
    filters.episodeMaxRuntimeMinutes,
  );
  requireWindow(filters.movieMinRuntimeMinutes, filters.movieMaxRuntimeMinutes);

  if (filters.yearsExtras.size !== 0 && yearFrom === null) {
    throw new RulesTypeError("Unknown year fields need years");
  }
  if (filters.runtimeExtras.size !== 0 && !filtersHasAnyRuntime(filters)) {
    throw new RulesTypeError("Unknown runtime fields need a runtime");
  }
  if (
    filters.episodeRuntimeExtras.size !== 0 &&
    !hasEpisodeRuntimeWindow(filters)
  ) {
    throw new RulesTypeError("Unknown episode runtime fields need a window");
  }
  if (
    filters.movieRuntimeExtras.size !== 0 &&
    !hasMovieRuntimeWindow(filters)
  ) {
    throw new RulesTypeError("Unknown movie runtime fields need a window");
  }

  requireFreeExtras(
    filters.extras,
    withMore(RULES_VOCABULARY.FILTERS, usedFilterNames(filters)),
  );
  requireFreeExtras(filters.yearsExtras, RULES_VOCABULARY.FILTER_YEARS);
  requireFreeExtras(
    filters.runtimeExtras,
    withMore(RULES_VOCABULARY.FILTER_RUNTIME, usedRuntimeNames(filters)),
  );
  requireFreeExtras(
    filters.episodeRuntimeExtras,
    RULES_VOCABULARY.FILTER_RUNTIME,
  );
  requireFreeExtras(
    filters.movieRuntimeExtras,
    RULES_VOCABULARY.FILTER_RUNTIME,
  );
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* ChannelRules.kt: ChannelRules                                                                                     */
/* ---------------------------------------------------------------------------------------------------------------- */

/**
 * The channel rules of format versions 1 to 4 (version 4 has the fields of version 3; it matches studios under
 * studio fold 2, ADR-0026). A file holds only what its `formatVersion` allows: `requiredVersion`
 * is the lowest version that has every feature the rules use, and the version must not be below it.
 *
 * A field with a default is `null` when the file did not write it, so a rewrite does not invent it. The `effective…`
 * functions give the value to use. Fields this version does not know are in the `extras` of the object that held
 * them. `seed` is a number here and is written back as the same canonical decimal string it was read from.
 */
export interface ChannelRules {
  readonly formatVersion: number;
  readonly name: string | null;
  readonly seed: bigint;
  readonly sources: readonly Source[];
  readonly exclusions: readonly Source[] | null;
  readonly maxRating: string | null;
  readonly ordering: Ordering | null;
  readonly timing: Timing;
  readonly filler: Filler | null;
  readonly filters: Filters | null;
  readonly extras: JsonObject;
}

/** The ordering mode to use: `shuffle` when the file has no `ordering`. */
export function orderingMode(rules: ChannelRules): OrderingMode {
  return rules.ordering === null ? "shuffle" : rules.ordering.mode;
}

/** The filler mode to use: `none` when the file has no `filler`. */
export function fillerMode(rules: ChannelRules): FillerMode {
  return rules.filler === null ? "none" : rules.filler.mode;
}

/** The exclusions to use: none when the file has no `exclusions`. */
export function effectiveExclusions(rules: ChannelRules): readonly Source[] {
  return rules.exclusions ?? [];
}

/**
 * The caps in force, or null when none are. `rotation` always has caps (the defaults when the file gives none), a
 * `shuffle` has them only when the file gives `caps`, and the other modes ignore them.
 */
export function effectiveCaps(rules: ChannelRules): OrderingCaps | null {
  switch (orderingMode(rules)) {
    case "rotation": {
      const caps = rules.ordering === null ? null : rules.ordering.caps;
      return caps ?? { series: null, film: null, extras: NO_EXTRAS };
    }
    case "shuffle":
      return rules.ordering === null ? null : rules.ordering.caps;
    default:
      return null;
  }
}

/**
 * The lowest format version that has every feature these rules use: 3 for a version 3 feature (a studio source or
 * exclusion, a `tags`, `studios` or `notGenres` filter, a per-kind runtime, the `curated` order or one of its
 * tunables), 2 for a version 2 feature, else 1.
 */
export function requiredVersion(rules: ChannelRules): number {
  const exclusions = effectiveExclusions(rules);
  const usesV3 =
    rules.sources.some((source) => source.kind === "studio") ||
    exclusions.some((source) => source.kind === "studio") ||
    (rules.filters !== null && filtersUsesVersion3(rules.filters)) ||
    orderingMode(rules) === "curated" ||
    (rules.ordering !== null && rules.ordering.repeatGapMinutes !== null) ||
    (rules.ordering !== null && rules.ordering.pairUpToMinutes !== null);
  const usesV2 =
    rules.sources.some((source) => source.kind === "item") ||
    exclusions.some((source) => source.kind === "item") ||
    rules.filters !== null ||
    orderingMode(rules) === "rotation" ||
    orderingMode(rules) === "inOrder" ||
    (rules.ordering !== null && rules.ordering.caps !== null);
  if (usesV3) {
    return RULES_VOCABULARY.VERSION_3;
  }
  if (usesV2) {
    return RULES_VOCABULARY.VERSION_2;
  }
  return 1;
}

/** Fails unless `rules` are ones the file may hold. */
export function checkChannelRules(rules: ChannelRules): void {
  // Kotlin's Seed is unsigned: the reader refuses anything else, so it must never be written (seen on copies).
  if (rules.seed < 0n || rules.seed !== BigInt.asUintN(64, rules.seed)) {
    throw new RulesTypeError("seed must be from 0 to 18446744073709551615");
  }
  for (const source of rules.sources) {
    checkSource(source);
  }
  for (const source of effectiveExclusions(rules)) {
    checkSource(source);
  }
  if (rules.filler !== null) {
    checkFiller(rules.filler);
  }
  if (rules.ordering !== null) {
    checkOrdering(rules.ordering);
  }
  checkTiming(rules.timing);
  if (rules.filters !== null) {
    checkFilters(rules.filters);
  }

  if (
    rules.formatVersion < 1 ||
    rules.formatVersion > RULES_LIMITS.SUPPORTED_FORMAT_VERSION
  ) {
    throw new RulesTypeError("Only format versions 1 to 7 can be held");
  }
  if (rules.formatVersion < requiredVersion(rules)) {
    throw new RulesTypeError(
      "The file version is below the lowest that has these features",
    );
  }
  if (rules.name !== null) {
    requireText(rules.name, RULES_LIMITS.MAX_NAME_CODE_POINTS, "The name");
  }
  if (
    rules.sources.length < 1 ||
    rules.sources.length > RULES_LIMITS.MAX_LIST_ENTRIES
  ) {
    throw new RulesTypeError("There are 1 to 256 sources");
  }
  if (effectiveExclusions(rules).length > RULES_LIMITS.MAX_LIST_ENTRIES) {
    throw new RulesTypeError("There are at most 256 exclusions");
  }
  if (
    rules.maxRating !== null &&
    !RULES_VOCABULARY.RATINGS.has(rules.maxRating)
  ) {
    throw new RulesTypeError("The rating is not on the ladder");
  }
  if (
    effectiveCaps(rules) !== null &&
    effectiveEpochHours(rules.timing) < RULES_VOCABULARY.CAPS_EPOCH_HOURS
  ) {
    throw new RulesTypeError("Caps need a 24-hour epoch");
  }
  requireFreeExtras(rules.extras, topLevel(rules.formatVersion));
  if (rules.ordering !== null) {
    requireFreeExtras(
      rules.ordering.extras,
      RULES_VOCABULARY.ordering(rules.formatVersion),
    );
  }
  if (rules.filters !== null) {
    requireFreeExtras(
      rules.filters.extras,
      RULES_VOCABULARY.filters(rules.formatVersion),
    );
    requireFreeExtras(
      rules.filters.runtimeExtras,
      RULES_VOCABULARY.filterRuntime(rules.formatVersion),
    );
  }
}

/** A copy of `extras` without the keys `known` holds. */
function withoutKnown(
  extras: JsonObject,
  known: ReadonlySet<string>,
): JsonObject {
  const kept: JsonObject = new Map();
  for (const [key, value] of extras) {
    if (!known.has(key)) {
      kept.set(key, value);
    }
  }
  return kept;
}

/**
 * These rules at `version`, with any extra whose key `version` knows dropped (top level, `ordering`, `filters` and
 * `filters.runtime`), so a file that kept `filters`, `caps` or `tags` as unknown fields can move up and get real ones.
 * That drops data: call it only on an explicit upgrade, never to normalise a file on the way through.
 */
export function withVersion(
  rules: ChannelRules,
  version: number,
): ChannelRules {
  const ordering = rules.ordering;
  const filters = rules.filters;
  return {
    ...rules,
    formatVersion: version,
    ordering:
      ordering === null
        ? null
        : {
            ...ordering,
            extras: withoutKnown(
              ordering.extras,
              RULES_VOCABULARY.ordering(version),
            ),
          },
    filters:
      filters === null
        ? null
        : {
            ...filters,
            extras: withoutKnown(
              filters.extras,
              RULES_VOCABULARY.filters(version),
            ),
            runtimeExtras: withoutKnown(
              filters.runtimeExtras,
              RULES_VOCABULARY.filterRuntime(version),
            ),
          },
    extras: withoutKnown(rules.extras, topLevel(version)),
  };
}

/** True when the rules hold a `studio` source, a `studio` exclusion or a `studios` filter: the studio features. */
export function usesStudios(rules: ChannelRules): boolean {
  return (
    rules.sources.some((source) => source.kind === "studio") ||
    effectiveExclusions(rules).some((source) => source.kind === "studio") ||
    (rules.filters !== null && rules.filters.studios !== null)
  );
}

/**
 * True when studio names match under studio fold 2 (a file that says 4 or more, ADR-0026), false under studio fold 1
 * (1 to 3).
 */
export function matchesStudiosByFold2(rules: ChannelRules): boolean {
  return rules.formatVersion >= STUDIO_FOLD_2_GATE.FORMAT_VERSION;
}

/**
 * The version the app writes these rules at (ADR-0026, Versioning), for rules made from a file that said
 * `previousVersion` (null for new rules), with the gate as `gatePassed`: `requiredVersion`, except for rules that
 * `usesStudios`: 4 once the gate has passed, and before it never lower than the version they were read at, so a file
 * that says 4 is not written back as 3. `requiredVersion` is not changed by the gate: a studio file that says 3 stays
 * valid.
 */
export function writeVersion(
  rules: ChannelRules,
  previousVersion: number | null = rules.formatVersion,
  gatePassed: boolean = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4,
): number {
  // A file that said 5 or more (the spread day end, a behaviour version) is written at that version, never lower,
  // whatever the rules hold. That reads `previousVersion`, never the rules' own `formatVersion`: new rules are built at
  // the newest version this app reads and must not be written at it for that reason alone.
  if (
    previousVersion !== null &&
    previousVersion >= SPREAD_DAY_END.FORMAT_VERSION
  )
    return previousVersion;
  const required = requiredVersion(rules);
  if (!usesStudios(rules)) return required;
  if (gatePassed) return STUDIO_FOLD_2_GATE.FORMAT_VERSION;
  return Math.max(required, previousVersion ?? required);
}

/**
 * These rules at their `writeVersion`: what a writer that edits rules should write. That is the lowest version that
 * has their features, except that rules with a studio feature are never written below the version they said, and are
 * written at 4 once the gate (`gatePassed`) has passed.
 */
export function normalised(
  rules: ChannelRules,
  gatePassed: boolean = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4,
): ChannelRules {
  return withVersion(
    rules,
    writeVersion(rules, rules.formatVersion, gatePassed),
  );
}

/**
 * These rules as the app keeps them after reading, importing or restoring them (ADR-0026, Versioning, the upgrade):
 * once the gate (`gatePassed`) has passed, rules that say 3 and hold a studio feature say 4, and nothing else changes;
 * otherwise they are returned as they are. Rules that say 1 or 2 are never upgraded, and rules at 4 are left alone.
 */
export function upgradedToStudioFold2(
  rules: ChannelRules,
  gatePassed: boolean = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4,
): ChannelRules {
  return gatePassed &&
    rules.formatVersion === RULES_VOCABULARY.VERSION_3 &&
    usesStudios(rules)
    ? { ...rules, formatVersion: STUDIO_FOLD_2_GATE.FORMAT_VERSION }
    : rules;
}

/** True when the rules spread the end of the day as station breaks: a file that says 5 or more (ADR-0027). */
export function spreadsDayEnd(rules: ChannelRules): boolean {
  return rules.formatVersion >= SPREAD_DAY_END.FORMAT_VERSION;
}

/**
 * The version new rules are written at (ADR-0027, ADR-0022's addendum, ADR-0034, ADR-0035): a channel made in the app
 * (from scratch or copied from another channel's rules, said at `previousVersion`) and a resolved starter. It is
 * `writeVersion` with one floor: 7 (the fair curated walk) once the writer gate `format7Gate` has passed, else 6
 * (curated passes) once `format6Gate` has, else 5 (the spread day end). This and `writeVersion` are the one version
 * policy: an edit of stored rules uses `writeVersion` alone. `gatePassed` (the format 4 gate) is passed through but
 * cannot change the result: everything it decides is below the floor.
 */
export function newRulesWriteVersion(
  rules: ChannelRules,
  previousVersion: number | null,
  gatePassed: boolean = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4,
  format6Gate: boolean = CURATED_ACROSS_DAYS.WRITES_FORMAT_6,
  format7Gate: boolean = FAIR_WALK.WRITES_FORMAT_7,
): number {
  let floor: number = SPREAD_DAY_END.FORMAT_VERSION;
  if (format6Gate) floor = CURATED_ACROSS_DAYS.FORMAT_VERSION;
  if (format7Gate) floor = FAIR_WALK.FORMAT_VERSION;
  return Math.max(floor, writeVersion(rules, previousVersion, gatePassed));
}
