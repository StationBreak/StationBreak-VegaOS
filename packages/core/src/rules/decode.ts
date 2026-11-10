// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { strictId } from "../primitives/canonicalId";
import { parseSeed } from "../primitives/seeds";
import type { JsonNumber, JsonObject, JsonValue } from "./strictJson";
import { isWholeNumber } from "./strictJson";
import type {
  BroadcastDay,
  ChannelRules,
  Filler,
  FillerMode,
  FilterKind,
  Filters,
  Ordering,
  OrderingCaps,
  Source,
  Timing,
} from "./types";
import {
  FILLER_MODES,
  FILLER_MODE_WIRE_NAME,
  FILTER_KINDS,
  FILTER_KIND_WIRE_NAME,
  NO_EXTRAS,
  checkBroadcastDay,
  checkChannelRules,
  checkFiller,
  checkFilters,
  checkOrdering,
  checkOrderingCaps,
  checkSource,
  checkTiming,
  effectiveStart,
} from "./types";
import type { OrderingMode } from "./vocabulary";
import {
  ORDERING_MODES,
  ORDERING_MODE_WIRE_NAME,
  RULES_LIMITS,
  RULES_VOCABULARY,
  codePoints,
  filters as filterFields,
  filterRuntime as runtimeFields,
  ordering as orderingFields,
  topLevel,
} from "./vocabulary";

/**
 * The JSON-to-types half of the rules reader, translated from the Kotlin `Fields.kt`, `RulesDecoder.kt`,
 * `SourceDecoder.kt`, `TimingDecoder.kt` and `FiltersDecoder.kt`. A wrong shape throws `InvalidRules`, which the
 * reader turns into `{ kind: "invalid" }`. A kind of source, ordering mode, filler mode or filter kind that this
 * version does not know is recorded in an `UnsupportedKinds` and skipped; it makes the file unsupported, not invalid.
 *
 * The input is what `parseStrictJson` returns: an object is a `Map`, an array is a `JsonValue[]`, a string is a
 * `string`, and a number keeps its exact spelling in `{ kind: "number", text }`.
 */

/** Thrown wherever the Kotlin decoders call `invalid(...)`, with the same reason string. */
export class InvalidRules extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = "InvalidRules";
    this.reason = reason;
  }
}

function invalid(reason: string): never {
  throw new InvalidRules(reason);
}

/** The first kind in a file that this version does not know. The file is then unsupported, not invalid. */
export class UnsupportedKinds {
  private firstReason: string | null = null;

  get reason(): string | null {
    return this.firstReason;
  }

  mark(what: string, value: string): void {
    if (this.firstReason === null) {
      this.firstReason = `${what} '${shown(value)}' is not known to this version`;
    }
  }
}

const MAX_SHOWN = 32;
const PLAIN_CHARACTER = /^[\p{L}\p{N}_-]$/u;

/** A kind name from the file is shown only when it is short and plain, so the reason holds no file content. */
function shown(value: string): string {
  const plainName =
    value.length <= MAX_SHOWN &&
    value.split("").every((character) => PLAIN_CHARACTER.test(character));
  return plainName ? value : "(odd name)";
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* Fields.kt                                                                                                        */
/* ---------------------------------------------------------------------------------------------------------------- */

const INT_MIN = -2147483648n;
const INT_MAX = 2147483647n;

/** The JSON number `element` is, or null when it is anything else. */
export function asNumber(element: JsonValue): JsonNumber | null {
  if (typeof element !== "object" || element === null) return null;
  if (element instanceof Map || Array.isArray(element)) return null;
  return element.kind === "number" ? element : null;
}

/** The JSON object `element` is, or null when it is anything else. */
export function asObject(element: JsonValue): JsonObject | null {
  return element instanceof Map ? element : null;
}

export function required(
  obj: JsonObject,
  key: string,
  path = "",
): JsonValue {
  const value = obj.get(key);
  if (value === undefined) {
    invalid(`${path.length === 0 ? key : `${path}.${key}`} is missing`);
  }
  return value;
}

export function string(element: JsonValue, path: string): string {
  if (typeof element !== "string") invalid(`${path} must be a string`);
  return element;
}

export function boolean(element: JsonValue, path: string): boolean {
  if (typeof element !== "boolean") invalid(`${path} must be true or false`);
  return element;
}

export function int(element: JsonValue, path: string): number {
  const number = asNumber(element);
  if (number === null || !isWholeNumber(number)) {
    invalid(`${path} must be a whole number`);
  }
  const text = number.text;
  const magnitude = text.startsWith("-") ? text.slice(1) : text;
  if (magnitude.length > 19) invalid(`${path} must be a whole number`);
  const value = BigInt(text);
  if (value < INT_MIN || value > INT_MAX) {
    invalid(`${path} must be a whole number`);
  }
  return Number(value);
}

export function ranged(
  element: JsonValue,
  path: string,
  min: number,
  max: number,
): number {
  const value = int(element, path);
  if (value < min || value > max) {
    invalid(`${path} must be from ${min} to ${max}`);
  }
  return value;
}

/** Text of 1 to `max` Unicode code points. */
export function name(
  element: JsonValue,
  path: string,
  max: number,
): string {
  const text = string(element, path);
  const length = codePoints(text);
  if (length < 1 || length > max) {
    invalid(`${path} must be 1 to ${max} characters`);
  }
  return text;
}

/** The fields of `obj` that are not in `known`, in their order. */
export function extras(
  obj: JsonObject,
  known: ReadonlySet<string>,
): JsonObject {
  const kept: JsonObject = new Map();
  for (const [key, value] of obj) {
    if (!known.has(key)) kept.set(key, value);
  }
  return kept;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* SourceDecoder.kt                                                                                                 */
/* ---------------------------------------------------------------------------------------------------------------- */

function withMore(
  base: ReadonlySet<string>,
  ...more: string[]
): ReadonlySet<string> {
  const next = new Set(base);
  for (const value of more) next.add(value);
  return next;
}

const SOURCE_KINDS_V1: ReadonlySet<string> = new Set([
  "library",
  "genre",
  "collection",
  "tag",
  "yearRange",
  "series",
]);
const SOURCE_KINDS_V2: ReadonlySet<string> = withMore(SOURCE_KINDS_V1, "item");
const SOURCE_KINDS_V3: ReadonlySet<string> = withMore(
  SOURCE_KINDS_V2,
  "studio",
);
const FILLER_SOURCE_KINDS: ReadonlySet<string> = new Set([
  "library",
  "collection",
  "tag",
]);
const MAX_LIST = RULES_LIMITS.MAX_LIST_ENTRIES;

const SOURCE_ID_FIELDS: ReadonlySet<string> = new Set(["type", "id"]);
const SOURCE_NAME_FIELDS: ReadonlySet<string> = new Set(["type", "name"]);
const SOURCE_YEAR_FIELDS: ReadonlySet<string> = new Set([
  "type",
  "from",
  "to",
]);

/** A source, with the check its Kotlin `init` block runs. Its arguments are read before the check, as in Kotlin. */
function sourceChecked<T extends Source>(source: T): T {
  checkSource(source);
  return source;
}

/** Reads sources, exclusions and filler sources. An unknown kind is recorded in `unsupported` and skipped. */
export class SourceDecoder {
  private readonly unsupported: UnsupportedKinds;
  private readonly kinds: ReadonlySet<string>;

  constructor(unsupported: UnsupportedKinds, version: number) {
    this.unsupported = unsupported;
    this.kinds =
      version >= RULES_VOCABULARY.VERSION_3
        ? SOURCE_KINDS_V3
        : version >= RULES_VOCABULARY.VERSION_2
          ? SOURCE_KINDS_V2
          : SOURCE_KINDS_V1;
  }

  list(element: JsonValue, path: string, min: number): Source[] {
    if (!Array.isArray(element)) invalid(`${path} must be a list`);
    if (element.length < min) {
      invalid(`${path} must have at least ${min} entry`);
    }
    if (element.length > MAX_LIST) {
      invalid(`${path} has more than ${MAX_LIST} entries`);
    }
    const sources: Source[] = [];
    element.forEach((item, index) => {
      const source = this.source(item, `${path}[${index}]`, false);
      if (source !== null) sources.push(source);
    });
    return sources;
  }

  source(element: JsonValue, path: string, filler: boolean): Source | null {
    const obj = asObject(element);
    if (obj === null) invalid(`${path} must be an object`);
    const type = string(required(obj, "type", path), `${path}.type`);
    const known = this.kinds.has(type);
    if (known && filler && !FILLER_SOURCE_KINDS.has(type)) {
      invalid(`${path}.type must be library, collection or tag`);
    }
    if (!known) this.unsupported.mark("source kind", type);
    return known ? this.build(type, obj, path) : null;
  }

  private build(type: string, obj: JsonObject, path: string): Source {
    switch (type) {
      case "library":
        return sourceChecked({
          kind: "library",
          id: this.id(obj, path),
          extras: extras(obj, SOURCE_ID_FIELDS),
        });
      case "collection":
        return sourceChecked({
          kind: "collection",
          id: this.id(obj, path),
          extras: extras(obj, SOURCE_ID_FIELDS),
        });
      case "series":
        return sourceChecked({
          kind: "series",
          id: this.id(obj, path),
          extras: extras(obj, SOURCE_ID_FIELDS),
        });
      case "item":
        return sourceChecked({
          kind: "item",
          id: this.id(obj, path),
          extras: extras(obj, SOURCE_ID_FIELDS),
        });
      case "genre":
        return sourceChecked({
          kind: "genre",
          name: this.sourceName(obj, path),
          extras: extras(obj, SOURCE_NAME_FIELDS),
        });
      case "tag":
        return sourceChecked({
          kind: "tag",
          name: this.sourceName(obj, path),
          extras: extras(obj, SOURCE_NAME_FIELDS),
        });
      case "studio":
        return sourceChecked({
          kind: "studio",
          name: this.sourceName(obj, path),
          extras: extras(obj, SOURCE_NAME_FIELDS),
        });
      default:
        return this.yearRange(obj, path);
    }
  }

  private id(obj: JsonObject, path: string): string {
    const text = string(required(obj, "id", path), `${path}.id`);
    const parsed = strictId(text);
    if (parsed === null) {
      invalid(`${path}.id must be 32 lower-case hexadecimal characters`);
    }
    return parsed;
  }

  private sourceName(obj: JsonObject, path: string): string {
    return name(
      required(obj, "name", path),
      `${path}.name`,
      RULES_LIMITS.MAX_TEXT_CODE_POINTS,
    );
  }

  private yearRange(obj: JsonObject, path: string): Source {
    const from = ranged(
      required(obj, "from", path),
      `${path}.from`,
      RULES_VOCABULARY.MIN_YEAR,
      RULES_VOCABULARY.MAX_YEAR,
    );
    const to = ranged(
      required(obj, "to", path),
      `${path}.to`,
      RULES_VOCABULARY.MIN_YEAR,
      RULES_VOCABULARY.MAX_YEAR,
    );
    if (to < from) {
      invalid(`${path}.to must not be lower than ${path}.from`);
    }
    return sourceChecked({
      kind: "yearRange",
      from,
      to,
      extras: extras(obj, SOURCE_YEAR_FIELDS),
    });
  }
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* TimingDecoder.kt                                                                                                 */
/* ---------------------------------------------------------------------------------------------------------------- */

/** Reads the `timing` object and the `broadcastDay` inside it. */
export function timingOf(element: JsonValue): Timing {
  const obj = asObject(element);
  if (obj === null) invalid("timing must be an object");

  const epochElement = obj.get("epochHours");
  const epochHours =
    epochElement === undefined ? null : int(epochElement, "timing.epochHours");
  if (
    epochHours !== null &&
    !RULES_VOCABULARY.EPOCH_HOURS.has(epochHours)
  ) {
    invalid("timing.epochHours must be on the list");
  }

  const gridElement = obj.get("gridMinutes");
  const grid =
    gridElement === undefined ? null : int(gridElement, "timing.gridMinutes");
  if (grid !== null && !RULES_VOCABULARY.GRID_MINUTES.has(grid)) {
    invalid("timing.gridMinutes must be 15, 30 or 60");
  }

  const broadcastDay = broadcastDayOf(
    required(obj, "broadcastDay", "timing"),
  );
  if (
    grid === RULES_VOCABULARY.HOURLY_GRID &&
    !effectiveStart(broadcastDay).endsWith(":00")
  ) {
    invalid(
      "timing.broadcastDay.start must be on the hour when timing.gridMinutes is 60",
    );
  }

  const blockElement = obj.get("blockLength");
  const blockLength =
    blockElement === undefined
      ? null
      : ranged(
          blockElement,
          "timing.blockLength",
          1,
          RULES_VOCABULARY.MAX_BLOCK_LENGTH,
        );

  const alignElement = obj.get("alignToGrid");
  const alignToGrid =
    alignElement === undefined
      ? null
      : boolean(alignElement, "timing.alignToGrid");

  const graceElement = obj.get("graceHours");
  const graceHours =
    graceElement === undefined
      ? null
      : ranged(
          graceElement,
          "timing.graceHours",
          0,
          RULES_VOCABULARY.MAX_GRACE_HOURS,
        );

  const runtimeElement = obj.get("minRuntimeSeconds");
  const minRuntimeSeconds =
    runtimeElement === undefined
      ? null
      : ranged(
          runtimeElement,
          "timing.minRuntimeSeconds",
          1,
          RULES_VOCABULARY.MAX_MIN_RUNTIME_SECONDS,
        );

  const timing: Timing = {
    blockLength,
    alignToGrid,
    epochHours,
    graceHours,
    gridMinutes: grid,
    minRuntimeSeconds,
    broadcastDay,
    extras: extras(obj, RULES_VOCABULARY.TIMING),
  };
  checkTiming(timing);
  return timing;
}

function broadcastDayOf(element: JsonValue): BroadcastDay {
  const obj = asObject(element);
  if (obj === null) invalid("timing.broadcastDay must be an object");
  const path = "timing.broadcastDay";
  const offset = ranged(
    required(obj, "utcOffsetMinutes", path),
    `${path}.utcOffsetMinutes`,
    RULES_VOCABULARY.MIN_OFFSET,
    RULES_VOCABULARY.MAX_OFFSET,
  );
  if (offset % RULES_VOCABULARY.OFFSET_STEP !== 0) {
    invalid(`${path}.utcOffsetMinutes must be a multiple of 15`);
  }
  const startElement = obj.get("start");
  const start =
    startElement === undefined
      ? null
      : string(startElement, `${path}.start`);
  const validStart = start === null || RULES_VOCABULARY.START_TIME.test(start);
  if (!validStart) invalid(`${path}.start must be HH:MM on a half hour`);
  const day: BroadcastDay = {
    utcOffsetMinutes: offset,
    start,
    extras: extras(obj, RULES_VOCABULARY.BROADCAST_DAY),
  };
  checkBroadcastDay(day);
  return day;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* FiltersDecoder.kt                                                                                                */
/* ---------------------------------------------------------------------------------------------------------------- */

interface RuntimeWindow {
  readonly min: number | null;
  readonly max: number | null;
  readonly extras: JsonObject;
  readonly episode: RuntimeWindow | null;
  readonly movie: RuntimeWindow | null;
}

/** True when neither end of the window is set, the Kotlin `Runtime.isEmpty`. */
function windowIsEmpty(window: RuntimeWindow): boolean {
  return window.min === null && window.max === null;
}

interface Lists {
  readonly notGenres: readonly string[] | null;
  readonly tags: readonly string[] | null;
  readonly studios: readonly string[] | null;
}

const NO_LISTS: Lists = { notGenres: null, tags: null, studios: null };

interface Years {
  readonly from: number;
  readonly to: number;
  readonly extras: JsonObject;
}

/**
 * Reads the `filters` object of a file of format `version` (2 or 3). The parts that version 3 adds are read only when
 * `version` is 3; in a version 2 file they are unknown fields. An unknown `kind` is recorded in `unsupported`.
 */
export class FiltersDecoder {
  private readonly unsupported: UnsupportedKinds;
  private readonly version: number;
  private readonly v3: boolean;

  constructor(unsupported: UnsupportedKinds, version: number) {
    this.unsupported = unsupported;
    this.version = version;
    this.v3 = version >= RULES_VOCABULARY.VERSION_3;
  }

  filters(element: JsonValue): Filters | null {
    const obj = asObject(element);
    if (obj === null) invalid("filters must be an object");

    const genresElement = obj.get("genres");
    const genres =
      genresElement === undefined
        ? null
        : names(genresElement, "filters.genres");
    const lists = this.v3 ? this.versionThreeLists(obj) : NO_LISTS;
    const yearsElement = obj.get("years");
    const years = yearsElement === undefined ? null : yearsOf(yearsElement);
    const runtimeElement = obj.get("runtime");
    const runtime =
      runtimeElement === undefined ? null : this.runtime(runtimeElement);
    const kindElement = obj.get("kind");
    const kind = kindElement === undefined ? null : this.kind(kindElement);
    const kept = extras(obj, filterFields(this.version));
    // An unknown kind makes the file unsupported, but only after every other part has been checked.
    if (kindElement !== undefined && kind === null) return null;

    const filters: Filters = {
      genres,
      yearFrom: years === null ? null : years.from,
      yearTo: years === null ? null : years.to,
      minRuntimeMinutes: runtime === null ? null : runtime.min,
      maxRuntimeMinutes: runtime === null ? null : runtime.max,
      kind,
      extras: kept,
      yearsExtras: years === null ? NO_EXTRAS : years.extras,
      runtimeExtras: runtime === null ? NO_EXTRAS : runtime.extras,
      tags: lists.tags,
      studios: lists.studios,
      notGenres: lists.notGenres,
      episodeMinRuntimeMinutes:
        runtime === null || runtime.episode === null
          ? null
          : runtime.episode.min,
      episodeMaxRuntimeMinutes:
        runtime === null || runtime.episode === null
          ? null
          : runtime.episode.max,
      movieMinRuntimeMinutes:
        runtime === null || runtime.movie === null ? null : runtime.movie.min,
      movieMaxRuntimeMinutes:
        runtime === null || runtime.movie === null ? null : runtime.movie.max,
      episodeRuntimeExtras:
        runtime === null || runtime.episode === null
          ? NO_EXTRAS
          : runtime.episode.extras,
      movieRuntimeExtras:
        runtime === null || runtime.movie === null
          ? NO_EXTRAS
          : runtime.movie.extras,
    };
    checkFilters(filters);
    return filters;
  }

  private versionThreeLists(obj: JsonObject): Lists {
    const notGenresElement = obj.get("notGenres");
    const notGenres =
      notGenresElement === undefined
        ? null
        : names(notGenresElement, "filters.notGenres");
    const tagsElement = obj.get("tags");
    const tags =
      tagsElement === undefined ? null : names(tagsElement, "filters.tags");
    const studiosElement = obj.get("studios");
    const studios =
      studiosElement === undefined
        ? null
        : names(studiosElement, "filters.studios");
    return { notGenres, tags, studios };
  }

  private kind(element: JsonValue): FilterKind | null {
    const text = string(element, "filters.kind");
    const kind = FILTER_KINDS.find(
      (candidate) => FILTER_KIND_WIRE_NAME[candidate] === text,
    );
    if (kind === undefined) {
      this.unsupported.mark("filter kind", text);
      return null;
    }
    return kind;
  }

  private runtime(element: JsonValue): RuntimeWindow {
    const obj = asObject(element);
    if (obj === null) invalid("filters.runtime must be an object");
    const general = this.window(
      obj,
      "filters.runtime",
      runtimeFields(this.version),
    );
    const episodeElement = this.v3 ? obj.get("episode") : undefined;
    const episode =
      episodeElement === undefined
        ? null
        : this.kindWindow(episodeElement, "filters.runtime.episode");
    const movieElement = this.v3 ? obj.get("movie") : undefined;
    const movie =
      movieElement === undefined
        ? null
        : this.kindWindow(movieElement, "filters.runtime.movie");
    // In version 3 a window for one kind is a runtime on its own; in version 2 the general window is required.
    if (windowIsEmpty(general) && episode === null && movie === null) {
      invalid("filters.runtime needs minMinutes or maxMinutes");
    }
    return {
      min: general.min,
      max: general.max,
      extras: general.extras,
      episode,
      movie,
    };
  }

  private kindWindow(element: JsonValue, path: string): RuntimeWindow {
    const obj = asObject(element);
    if (obj === null) invalid(`${path} must be an object`);
    const result = this.window(obj, path, RULES_VOCABULARY.FILTER_RUNTIME);
    if (windowIsEmpty(result)) {
      invalid(`${path} needs minMinutes or maxMinutes`);
    }
    return result;
  }

  private window(
    obj: JsonObject,
    path: string,
    known: ReadonlySet<string>,
  ): RuntimeWindow {
    const minElement = obj.get("minMinutes");
    const min =
      minElement === undefined
        ? null
        : ranged(
            minElement,
            `${path}.minMinutes`,
            1,
            RULES_VOCABULARY.MAX_RUNTIME_MINUTES,
          );
    const maxElement = obj.get("maxMinutes");
    const max =
      maxElement === undefined
        ? null
        : ranged(
            maxElement,
            `${path}.maxMinutes`,
            1,
            RULES_VOCABULARY.MAX_RUNTIME_MINUTES,
          );
    if (min !== null && max !== null && min > max) {
      invalid(`${path}.maxMinutes must not be below minMinutes`);
    }
    return { min, max, extras: extras(obj, known), episode: null, movie: null };
  }
}

function names(element: JsonValue, path: string): readonly string[] {
  if (!Array.isArray(element)) invalid(`${path} must be a list`);
  if (element.length === 0) invalid(`${path} must have at least 1 entry`);
  if (element.length > RULES_LIMITS.MAX_LIST_ENTRIES) {
    invalid(`${path} has more than 256 entries`);
  }
  return element.map((item, index) =>
    name(item, `${path}[${index}]`, RULES_LIMITS.MAX_TEXT_CODE_POINTS),
  );
}

function yearsOf(element: JsonValue): Years {
  const obj = asObject(element);
  if (obj === null) invalid("filters.years must be an object");
  const path = "filters.years";
  const from = ranged(
    required(obj, "from", path),
    `${path}.from`,
    RULES_VOCABULARY.MIN_YEAR,
    RULES_VOCABULARY.MAX_YEAR,
  );
  const to = ranged(
    required(obj, "to", path),
    `${path}.to`,
    RULES_VOCABULARY.MIN_YEAR,
    RULES_VOCABULARY.MAX_YEAR,
  );
  if (to < from) {
    invalid("filters.years.to must not be lower than filters.years.from");
  }
  return { from, to, extras: extras(obj, RULES_VOCABULARY.FILTER_YEARS) };
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* RulesDecoder.kt                                                                                                  */
/* ---------------------------------------------------------------------------------------------------------------- */

const V2_MODES: ReadonlySet<OrderingMode> = new Set(["rotation", "inOrder"]);
const V3_MODES: ReadonlySet<OrderingMode> = new Set(["curated"]);
const FILLER_FIELDS: ReadonlySet<string> = new Set([
  "mode",
  "every",
  "source",
]);

/**
 * Builds `ChannelRules` from the JSON of a file of format `version`; a feature of version 2 or 3 is read only when the
 * file says that version or later. Throws `InvalidRules` for a wrong shape; an unknown kind is recorded in
 * `unsupported` and the rest of the file is still checked.
 */
export class RulesDecoder {
  readonly unsupported = new UnsupportedKinds();
  private readonly version: number;
  private readonly sources: SourceDecoder;
  private readonly filtersDecoder: FiltersDecoder;
  private readonly modes: readonly OrderingMode[];

  constructor(version: number) {
    this.version = version;
    this.sources = new SourceDecoder(this.unsupported, version);
    this.filtersDecoder = new FiltersDecoder(this.unsupported, version);
    this.modes = ORDERING_MODES.filter(
      (mode) =>
        (version >= RULES_VOCABULARY.VERSION_2 || !V2_MODES.has(mode)) &&
        (version >= RULES_VOCABULARY.VERSION_3 || !V3_MODES.has(mode)),
    );
  }

  rules(root: JsonObject): ChannelRules {
    const formatVersion = int(required(root, "formatVersion"), "formatVersion");

    const nameElement = root.get("name");
    const decodedName =
      nameElement === undefined
        ? null
        : name(nameElement, "name", RULES_LIMITS.MAX_NAME_CODE_POINTS);

    const seed = this.seed(root);

    const sources = this.sources.list(required(root, "sources"), "sources", 1);

    const exclusionsElement = root.get("exclusions");
    const exclusions =
      exclusionsElement === undefined
        ? null
        : this.sources.list(exclusionsElement, "exclusions", 0);

    const maxRatingElement = root.get("maxRating");
    const maxRating =
      maxRatingElement === undefined
        ? null
        : this.maxRating(maxRatingElement);

    const orderingElement = root.get("ordering");
    const ordering =
      orderingElement === undefined
        ? null
        : this.ordering(orderingElement);

    const timing = timingOf(required(root, "timing"));

    const fillerElement = root.get("filler");
    const filler =
      fillerElement === undefined ? null : this.filler(fillerElement);

    const filtersElement =
      this.version >= RULES_VOCABULARY.VERSION_2
        ? root.get("filters")
        : undefined;
    const filters =
      filtersElement === undefined
        ? null
        : this.filtersDecoder.filters(filtersElement);

    const rules: ChannelRules = {
      formatVersion,
      name: decodedName,
      seed,
      sources,
      exclusions,
      maxRating,
      ordering,
      timing,
      filler,
      filters,
      extras: extras(root, topLevel(this.version)),
    };
    checkChannelRules(rules);
    return rules;
  }

  private seed(root: JsonObject): bigint {
    const element = required(root, "seed");
    const text = typeof element === "string" ? element : null;
    const seed = text === null ? null : parseSeed(text);
    if (seed === null) {
      invalid(
        "seed must be a decimal string from 0 to 18446744073709551615, with no leading zeros",
      );
    }
    return seed;
  }

  private maxRating(element: JsonValue): string {
    const text = string(element, "maxRating");
    if (!RULES_VOCABULARY.RATINGS.has(text)) {
      invalid("maxRating is not a rating on the ladder");
    }
    return text;
  }

  private ordering(element: JsonValue): Ordering | null {
    const obj = asObject(element);
    if (obj === null) invalid("ordering must be an object");
    const text = string(required(obj, "mode", "ordering"), "ordering.mode");
    const mode = this.modes.find(
      (candidate) => ORDERING_MODE_WIRE_NAME[candidate] === text,
    );
    if (mode === undefined) this.unsupported.mark("ordering mode", text);

    const capsElement =
      this.version >= RULES_VOCABULARY.VERSION_2 ? obj.get("caps") : undefined;
    const caps = capsElement === undefined ? null : this.caps(capsElement);

    const gapElement =
      this.version >= RULES_VOCABULARY.VERSION_3
        ? obj.get("repeatGapMinutes")
        : undefined;
    const repeatGapMinutes =
      gapElement === undefined
        ? null
        : ranged(
            gapElement,
            "ordering.repeatGapMinutes",
            0,
            RULES_VOCABULARY.MAX_REPEAT_GAP_MINUTES,
          );

    const pairElement =
      this.version >= RULES_VOCABULARY.VERSION_3
        ? obj.get("pairUpToMinutes")
        : undefined;
    const pairUpToMinutes =
      pairElement === undefined
        ? null
        : ranged(
            pairElement,
            "ordering.pairUpToMinutes",
            RULES_VOCABULARY.MIN_PAIR_UP_MINUTES,
            RULES_VOCABULARY.MAX_PAIR_UP_MINUTES,
          );

    if (mode === undefined) return null;

    const ordering: Ordering = {
      mode,
      caps,
      repeatGapMinutes,
      pairUpToMinutes,
      extras: extras(obj, orderingFields(this.version)),
    };
    checkOrdering(ordering);
    return ordering;
  }

  private caps(element: JsonValue): OrderingCaps {
    const obj = asObject(element);
    if (obj === null) invalid("ordering.caps must be an object");
    const seriesElement = obj.get("series");
    const series =
      seriesElement === undefined
        ? null
        : ranged(
            seriesElement,
            "ordering.caps.series",
            RULES_VOCABULARY.MIN_CAP,
            RULES_VOCABULARY.MAX_CAP,
          );
    const filmElement = obj.get("film");
    const film =
      filmElement === undefined
        ? null
        : ranged(
            filmElement,
            "ordering.caps.film",
            RULES_VOCABULARY.MIN_CAP,
            RULES_VOCABULARY.MAX_CAP,
          );
    const caps: OrderingCaps = {
      series,
      film,
      extras: extras(obj, RULES_VOCABULARY.CAPS),
    };
    checkOrderingCaps(caps);
    return caps;
  }

  private filler(element: JsonValue): Filler | null {
    const obj = asObject(element);
    if (obj === null) invalid("filler must be an object");
    const text = string(required(obj, "mode", "filler"), "filler.mode");
    const mode = FILLER_MODES.find(
      (candidate) => FILLER_MODE_WIRE_NAME[candidate] === text,
    );
    if (mode === undefined) this.unsupported.mark("filler mode", text);
    return mode === undefined ? null : this.build(mode, obj);
  }

  private build(mode: FillerMode, obj: JsonObject): Filler {
    const everyElement = obj.get("every");
    const every =
      everyElement === undefined
        ? null
        : ranged(
            everyElement,
            "filler.every",
            1,
            RULES_VOCABULARY.MAX_EVERY,
          );
    const sourceElement = obj.get("source");
    const source =
      sourceElement === undefined
        ? null
        : this.sources.source(sourceElement, "filler.source", true);
    if (mode === "betweenEveryN" && every === null) {
      invalid("filler.every is required for betweenEveryN");
    }
    const missingSource =
      mode !== "none" && source === null && this.unsupported.reason === null;
    if (missingSource) {
      invalid(`filler.source is required for ${FILLER_MODE_WIRE_NAME[mode]}`);
    }
    const filler: Filler = {
      mode,
      every,
      source,
      extras: extras(obj, FILLER_FIELDS),
    };
    checkFiller(filler);
    return filler;
  }
}
