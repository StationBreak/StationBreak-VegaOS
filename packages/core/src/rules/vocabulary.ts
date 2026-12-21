// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { JsonObject } from "./strictJson";

/**
 * The fixed names, ranges and limits of rules format versions 1 to 4 (version 4 knows the same fields as 3), shared by the reader and by the checks on the
 * types. Translated from the Kotlin `RulesVocabulary.kt`, `RulesLimits.kt`, `RatingLadder.kt` and `OrderingMode.kt`.
 */

/** Thrown wherever the Kotlin sources call `require(...)`, with the same reason string. */
export class RulesTypeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RulesTypeError";
  }
}

function ensure(condition: boolean, message: string): void {
  if (!condition) {
    throw new RulesTypeError(message);
  }
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* OrderingMode.kt                                                                                                  */
/* ---------------------------------------------------------------------------------------------------------------- */

/** The ordering modes of rules format versions 1 to 4, with the exact names a rules file uses. */
export const ORDERING_MODES = [
  "shuffle",
  "chronological",
  "randomInOrder",
  "rotation",
  "inOrder",
  "curated",
] as const;

export type OrderingMode = (typeof ORDERING_MODES)[number];

/** The `wireName` of each mode. */
export const ORDERING_MODE_WIRE_NAME: Readonly<Record<OrderingMode, string>> =
  Object.freeze({
    shuffle: "shuffle",
    chronological: "chronological",
    randomInOrder: "randomInOrder",
    rotation: "rotation",
    inOrder: "inOrder",
    curated: "curated",
  });

/** The mode a wire name stands for, or null when no mode uses it. */
export const ORDERING_MODE_FROM_WIRE_NAME: ReadonlyMap<string, OrderingMode> =
  new Map(
    ORDERING_MODES.map((mode): readonly [string, OrderingMode] => [
      ORDERING_MODE_WIRE_NAME[mode],
      mode,
    ]),
  );

export function orderingModeFromWireName(name: string): OrderingMode | null {
  return ORDERING_MODE_FROM_WIRE_NAME.get(name) ?? null;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* RatingLadder.kt                                                                                                  */
/* ---------------------------------------------------------------------------------------------------------------- */

/**
 * The tiers from the lowest (0) to the highest (7), each with the ladder spelling of its names. These are the only
 * values `maxRating` may take. Normalising and ranking a free-form rating string lives in `./rating`.
 */
export const RATING_TIERS: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(["TV-Y", "TV-G", "G", "Approved"]),
  Object.freeze(["TV-Y7", "TV-Y7-FV"]),
  Object.freeze(["TV-PG", "PG"]),
  Object.freeze(["PG-13"]),
  Object.freeze(["TV-14"]),
  Object.freeze(["R"]),
  Object.freeze(["TV-MA", "NC-17"]),
  Object.freeze(["TV-X", "TV-AO"]),
]);

/** Every name on the ladder, in its exact spelling. */
export const RATINGS: ReadonlySet<string> = collectRatings(RATING_TIERS);

function collectRatings(
  tiers: readonly (readonly string[])[],
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const tier of tiers) {
    for (const name of tier) {
      names.add(name);
    }
  }
  return names;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* RulesLimits.kt                                                                                                   */
/* ---------------------------------------------------------------------------------------------------------------- */

/** The limits a reader applies to a file from outside. Whole-file size and nesting checks live in `./strictJson`. */
export const RULES_LIMITS = {
  /** The newest version this reader reads. */
  SUPPORTED_FORMAT_VERSION: 7,
  MAX_BYTES: 256 * 1024,
  TOO_BIG: "The file is larger than 256 KiB",
  MAX_DEPTH: 16,
  MAX_LIST_ENTRIES: 256,
  MAX_NAME_CODE_POINTS: 100,
  MAX_TEXT_CODE_POINTS: 256,
} as const;

/** Unicode code points in `text`. A pair of surrogates counts once. */
export function codePoints(text: string): number {
  let count = 0;
  let i = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    const paired =
      c >= 0xd800 &&
      c <= 0xdbff &&
      i + 1 < text.length &&
      isLowSurrogate(text.charCodeAt(i + 1));
    i += paired ? 2 : 1;
    count++;
  }
  return count;
}

/** True when `text` has a surrogate that is not half of a pair. */
export function hasUnpairedSurrogate(text: string): boolean {
  let i = 0;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      if (i + 1 < text.length && isLowSurrogate(text.charCodeAt(i + 1))) {
        i += 2;
        continue;
      }
      return true;
    }
    if (c >= 0xdc00 && c <= 0xdfff) {
      return true;
    }
    i++;
  }
  return false;
}

function isLowSurrogate(c: number): boolean {
  return c >= 0xdc00 && c <= 0xdfff;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* RulesVocabulary.kt                                                                                               */
/* ---------------------------------------------------------------------------------------------------------------- */

const VERSION_2 = 2;
const VERSION_3 = 3;

function setOf(...values: string[]): ReadonlySet<string> {
  return new Set(values);
}

function withMore(
  base: ReadonlySet<string>,
  ...more: string[]
): ReadonlySet<string> {
  const next = new Set(base);
  for (const value of more) {
    next.add(value);
  }
  return next;
}

function numbersOf(...values: number[]): ReadonlySet<number> {
  return new Set(values);
}

const TOP_LEVEL_V1: ReadonlySet<string> = setOf(
  "formatVersion",
  "name",
  "seed",
  "sources",
  "exclusions",
  "maxRating",
  "ordering",
  "timing",
  "filler",
);
const TOP_LEVEL_V2: ReadonlySet<string> = withMore(TOP_LEVEL_V1, "filters");
const ORDERING_V1: ReadonlySet<string> = setOf("mode");
const ORDERING_V2: ReadonlySet<string> = withMore(ORDERING_V1, "caps");
const ORDERING_V3: ReadonlySet<string> = withMore(
  ORDERING_V2,
  "repeatGapMinutes",
  "pairUpToMinutes",
);
const CAPS: ReadonlySet<string> = setOf("series", "film");
const FILTERS: ReadonlySet<string> = setOf(
  "genres",
  "years",
  "runtime",
  "kind",
);
const FILTERS_V3: ReadonlySet<string> = withMore(
  FILTERS,
  "tags",
  "studios",
  "notGenres",
);
const FILTER_YEARS: ReadonlySet<string> = setOf("from", "to");
const FILTER_RUNTIME: ReadonlySet<string> = setOf("minMinutes", "maxMinutes");
const FILTER_RUNTIME_V3: ReadonlySet<string> = withMore(
  FILTER_RUNTIME,
  "episode",
  "movie",
);
const TIMING: ReadonlySet<string> = setOf(
  "blockLength",
  "alignToGrid",
  "epochHours",
  "graceHours",
  "gridMinutes",
  "minRuntimeSeconds",
  "broadcastDay",
);
const BROADCAST_DAY: ReadonlySet<string> = setOf("utcOffsetMinutes", "start");
const FILLER: ReadonlySet<string> = setOf("mode", "every", "source");

/** The top-level field names that `version` knows. */
export function topLevel(version: number): ReadonlySet<string> {
  return version >= VERSION_2 ? TOP_LEVEL_V2 : TOP_LEVEL_V1;
}

/** The `ordering` field names that `version` knows. */
export function ordering(version: number): ReadonlySet<string> {
  if (version >= VERSION_3) return ORDERING_V3;
  if (version >= VERSION_2) return ORDERING_V2;
  return ORDERING_V1;
}

/** The `filters` field names that `version` knows. */
export function filters(version: number): ReadonlySet<string> {
  return version >= VERSION_3 ? FILTERS_V3 : FILTERS;
}

/** The `filters.runtime` field names that `version` knows. */
export function filterRuntime(version: number): ReadonlySet<string> {
  return version >= VERSION_3 ? FILTER_RUNTIME_V3 : FILTER_RUNTIME;
}

/** Fails when `extras` holds a key the object already writes itself, which could change what the file means. */
export function requireFreeExtras(
  extras: JsonObject,
  known: ReadonlySet<string>,
): void {
  for (const key of extras.keys()) {
    ensure(
      !known.has(key),
      `An unknown field cannot reuse the known field name '${key}'`,
    );
  }
}

/** Fails unless `text` is 1 to `max` code points with no unpaired surrogate. */
export function requireText(text: string, max: number, what: string): void {
  const length = codePoints(text);
  ensure(
    length >= 1 && length <= max,
    `${what} must be 1 to ${max} characters`,
  );
  ensure(
    !hasUnpairedSurrogate(text),
    `${what} has a character that is not valid text`,
  );
}

export const RULES_VOCABULARY = {
  /** The names a `maxRating` may take: the rating ladder. */
  RATINGS,
  EPOCH_HOURS: numbersOf(1, 2, 3, 4, 6, 8, 12, 24),
  /** `^([01][0-9]|2[0-3]):(00|30)$`. A JavaScript `$` matches the very end, as Java's does not. */
  START_TIME: /^([01][0-9]|2[0-3]):(00|30)$/,
  TOP_LEVEL_V1,
  TOP_LEVEL_V2,
  ORDERING_V1,
  ORDERING_V2,
  ORDERING_V3,
  CAPS,
  FILTERS,
  FILTERS_V3,
  FILTER_YEARS,
  FILTER_RUNTIME,
  FILTER_RUNTIME_V3,
  GRID_MINUTES: numbersOf(15, 30, 60),
  TIMING,
  BROADCAST_DAY,
  FILLER,

  VERSION_2,
  VERSION_3,
  MAX_BLOCK_LENGTH: 100,
  MIN_CAP: 1,
  MAX_CAP: 10,
  MAX_RUNTIME_MINUTES: 1440,
  MAX_REPEAT_GAP_MINUTES: 1440,
  MIN_PAIR_UP_MINUTES: 1,
  MAX_PAIR_UP_MINUTES: 1440,
  DEFAULT_REPEAT_GAP_MINUTES: 180,
  DEFAULT_PAIR_UP_MINUTES: 35,
  CAPS_EPOCH_HOURS: 24,
  MAX_GRACE_HOURS: 48,
  MAX_MIN_RUNTIME_SECONDS: 3600,
  HOURLY_GRID: 60,
  MAX_EVERY: 1000,
  MIN_YEAR: 1,
  MAX_YEAR: 9999,
  MIN_OFFSET: -720,
  MAX_OFFSET: 840,
  OFFSET_STEP: 15,

  topLevel,
  ordering,
  filters,
  filterRuntime,
  requireFreeExtras,
  requireText,
} as const;
