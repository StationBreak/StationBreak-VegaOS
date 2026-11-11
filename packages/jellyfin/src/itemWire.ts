/**
 * The item decoder of issue #8: the wire shape of an `Items` page and its mapping to the model's `MediaItem`.
 *
 * Ported from the Kotlin client (`ItemDto`, `toMediaItem`, `studiosOf`, `providerIdsOf`, `createdAtOf`,
 * `premiereDateOf`, `duration`, `ITEM_KINDS`).
 *
 * Decoding is deliberately strict about types: a field that is present with the wrong type fails the whole page as
 * `NotJellyfin`, because a silent default would put a wrong value in the cache, where it could outlive every later
 * good answer. Missing, null and unknown fields are fine. One place is deliberately lenient and never fails a page:
 * a `ProviderIds` that is not an object is an empty map. An `Id`, `ParentId`, `SeriesId` or `SeasonId` that is text
 * but not an id fails the page, as in the Kotlin client: dropping one would silently change how an item is grouped.
 *
 * No server text ever reaches an error: the only failure is `{ kind: "NotJellyfin", causes: [] }`.
 */

import {
  canonicalIdOrNull,
  cleanStudioName,
  failure,
  normaliseId,
  ok,
} from "@stationbreak/core";
import type {
  CanonicalId,
  ItemKind,
  MediaItem,
  MediaServerError,
  ServerResult,
} from "@stationbreak/core";

/** One decoded page of `Items`: the whole library's count (present only on the first page), the window and items. */
export interface ItemsPage {
  readonly totalCount: number | null;
  readonly startIndex: number;
  readonly items: readonly MediaItem[];
}

/** The only failure the decoder produces; the shape is the port's `NotJellyfin` with no causes. */
const NOT_JELLYFIN: MediaServerError = { kind: "NotJellyfin", causes: [] };

/** A field that is present with the wrong type. Distinct from null (absent or null) and from every real value. */
const WRONG = Symbol("wrong");

type Wrong = typeof WRONG;

function pageFailure(): ServerResult<ItemsPage> {
  return failure(NOT_JELLYFIN);
}

/**
 * One `Items` page as the model's items. The page fails as a whole (`NotJellyfin`, no causes) when the text is not
 * JSON, when the root is not an object with an `Items` array, when `TotalRecordCount` or `StartIndex` is present but
 * not a whole number, or when any entry is not an object with a usable `Id` or has a field of the wrong type.
 */
export function decodeItemsPage(text: string): ServerResult<ItemsPage> {
  let root: unknown;
  try {
    root = JSON.parse(text) as unknown;
  } catch {
    return pageFailure();
  }
  if (!isRecord(root)) return pageFailure();

  const rawItems = root["Items"];
  if (!Array.isArray(rawItems)) return pageFailure();

  const totalCount = countField(root, "TotalRecordCount");
  if (totalCount === WRONG) return pageFailure();
  const startIndex = countField(root, "StartIndex");
  if (startIndex === WRONG) return pageFailure();

  const items: MediaItem[] = [];
  for (const rawItem of rawItems) {
    const item = toMediaItem(rawItem);
    if (item === WRONG) return pageFailure();
    items.push(item);
  }

  return ok({ totalCount, startIndex: startIndex ?? 0, items });
}

/** One decoded page of item IDs and nothing else. */
export interface IdsPage {
  readonly totalCount: number | null;
  readonly startIndex: number;
  readonly ids: readonly CanonicalId[];
}

/** A page read only for its IDs (`TotalRecordCount` and `StartIndex` as in [decodeItemsPage]); no other field is read. */
export function decodeIdsPage(text: string): ServerResult<IdsPage> {
  let root: unknown;
  try {
    root = JSON.parse(text) as unknown;
  } catch {
    return failure(NOT_JELLYFIN);
  }
  if (!isRecord(root)) return failure(NOT_JELLYFIN);
  const rawItems = root["Items"];
  if (!Array.isArray(rawItems)) return failure(NOT_JELLYFIN);
  const totalCount = countField(root, "TotalRecordCount");
  const startIndex = countField(root, "StartIndex");
  if (totalCount === WRONG || startIndex === WRONG) {
    return failure(NOT_JELLYFIN);
  }
  const ids: CanonicalId[] = [];
  for (const raw of rawItems) {
    const text = isRecord(raw) ? raw["Id"] : undefined;
    const id = typeof text === "string" ? itemIdOrNull(text) : null;
    if (id === null) return failure(NOT_JELLYFIN);
    ids.push(id);
  }
  return ok({ totalCount, startIndex: startIndex ?? 0, ids });
}

// ---------------------------------------------------------------------------------------------------------------
// Provider ids
// ---------------------------------------------------------------------------------------------------------------

/** The most provider ids kept for one item or series. */
const PROVIDER_IDS_MAX = 8;

/** The longest provider id value kept, in characters: a cut id could match the wrong title. */
const PROVIDER_ID_VALUE_MAX = 64;

/** The longest provider id key kept, in characters. */
const PROVIDER_ID_KEY_MAX = 32;

/** The providers a re-match trusts most: kept first when present, whatever else the server sends. */
const PREFERRED_PROVIDERS: readonly string[] = ["imdb", "tmdb", "tvdb"];

const PROVIDER_KEY = new RegExp(`^[a-z0-9._-]{1,${PROVIDER_ID_KEY_MAX}}$`);

/** Printable ASCII (U+0021 to U+007E), no spaces, `;` or `=`, at most 64 characters: safe for `k=v;k=v` storage. */
function usableProviderId(value: string): boolean {
  if (value.length === 0 || value.length > PROVIDER_ID_VALUE_MAX) return false;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 0x21 || code > 0x7e || code === SEMICOLON || code === EQUALS) {
      return false;
    }
  }
  return true;
}

const SEMICOLON = 0x3b;
const EQUALS = 0x3d;

/**
 * The provider ids of [raw] (the server's `ProviderIds` object: provider name to id). Keys are lower-cased and kept
 * only if they match `[a-z0-9._-]{1,32}`. A value is kept only if it is text, not blank, at most 64 characters and
 * printable ASCII (U+0021 to U+007E), no spaces, `;` or `=`; an entry that fails either test is dropped, never cut or
 * repaired. At most eight are kept: `imdb`, `tmdb` and `tvdb` first when present, then the rest in key order. The
 * result is sorted by key, so the same ids always give the same map. Keys that differ only in case keep the value of
 * the one that sorts first as sent. Anything but an object gives an empty map: an odd answer must not fail a page.
 *
 * The result is a `Map`, and the server's keys are only ever map keys, so a key named `__proto__` is an ordinary key.
 */
export function providerIdsOf(raw: unknown): ReadonlyMap<string, string> {
  if (!isRecord(raw)) return new Map<string, string>();

  const usable = new Map<string, string>();
  for (const key of Object.keys(raw).sort()) {
    const value = ownValue(raw, key);
    if (typeof value !== "string") continue;
    const name = key.toLowerCase();
    if (!PROVIDER_KEY.test(name)) continue;
    if (!usableProviderId(value)) continue;
    if (!usable.has(name)) usable.set(name, value);
  }

  // The Kotlin keeps these in a `TreeMap` of the lower-cased names: both the fill after the preferred providers and
  // the final order are by that name, not by the spelling the server used.
  const names = [...usable.keys()].sort();
  const chosen = new Set<string>();
  for (const provider of PREFERRED_PROVIDERS) {
    if (usable.has(provider)) chosen.add(provider);
  }
  for (const name of names) {
    if (chosen.size >= PROVIDER_IDS_MAX) break;
    chosen.add(name);
  }

  const kept = new Map<string, string>();
  for (const name of names) {
    const value = usable.get(name);
    if (chosen.has(name) && value !== undefined) kept.set(name, value);
  }
  return kept;
}

// ---------------------------------------------------------------------------------------------------------------
// Studios
// ---------------------------------------------------------------------------------------------------------------

/** The most studios kept for one item or series. */
const STUDIOS_MAX = 16;

/** The longest studio name kept, in characters: a cut name could match the wrong studio. */
const STUDIO_NAME_MAX = 256;

/**
 * The studio names of [raw] (the server's `Studios`: entries with an optional `Name`), in the server's order and
 * spelling (no case fold). A null entry, or one that is not an object or has a null, blank or non-string name, is
 * dropped, and so is a name over 256 characters. Each kept name is cleaned as it enters the cache
 * ([cleanStudioName]: control, bidi and other format characters and lone surrogates removed, then trimmed), so a
 * display and the kid hold's matcher see the same text; a name with nothing left is dropped. At most 16 are kept.
 */
export function studiosOf(raw: unknown): readonly string[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const names: string[] = [];
  for (const studio of raw) {
    if (names.length === STUDIOS_MAX) break;
    if (!isRecord(studio)) continue;
    const text = studio["Name"];
    if (typeof text !== "string" || text.length > STUDIO_NAME_MAX) continue;
    const cleaned: string | null = cleanStudioName(text);
    if (cleaned === null || cleaned === "") continue;
    names.push(cleaned);
  }
  return names;
}

// ---------------------------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------------------------

/**
 * `DateCreated` as the server's creation moment, in whole milliseconds since 1970-01-01T00:00:00Z: the floor of
 * `ticks / 10000` for `ticks` the time in 100 ns ticks, any UTC offset honoured, before 1970 too. A time with no
 * offset or zone is read as UTC. Null when the text is missing, unreadable or out of range: one odd date must not
 * fail a page. Never uses `Date.parse`, whose handling of a bare date-time is the platform's, not the spec's.
 */
export function createdAtOf(text: string | null): bigint | null {
  if (text === null) return null;
  return epochMsOf(text);
}

/**
 * The UTC calendar date (`YYYY-MM-DD`) of a `PremiereDate`, or null if it is missing, unreadable or its UTC year is
 * outside 1 to 9999, which the rules format does not allow. A time with no offset or zone is read as UTC, and an
 * offset can move the date, so the text is converted to UTC before the date is taken.
 */
export function premiereDateOf(text: string | null): string | null {
  if (text === null) return null;
  const epochMs = epochMsOf(text);
  if (epochMs === null) return null;
  const civil = civilFromDays(Number(floorDiv(epochMs, MS_PER_DAY)));
  if (civil.year < FIRST_YEAR || civil.year > LAST_YEAR) return null;
  return `${pad(civil.year, 4)}-${pad(civil.month, 2)}-${pad(civil.day, 2)}`;
}

/**
 * `RunTimeTicks` as the runtime, in exactly `floor(ticks / 10000)` milliseconds. A missing, zero or negative value
 * is no runtime.
 */
export function runtimeOf(ticks: number | null): bigint | null {
  if (ticks === null || ticks <= 0) return null;
  return BigInt(Math.trunc(ticks)) / TICKS_PER_MS;
}

/** `YYYY-MM-DDTHH:MM:SS`, an optional fraction of up to nine digits, and an optional `Z` or `±HH:MM` offset. */
const DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})?$/;

const FIRST_YEAR = 1;
const LAST_YEAR = 9999;

const ZERO = BigInt(0);
const ONE = BigInt(1);
const MS_PER_SECOND = BigInt(1000);
const MS_PER_MINUTE = BigInt(60_000);
const MS_PER_DAY = BigInt(86_400_000);
const TICKS_PER_MS = BigInt(10_000);
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_DAY_LIMIT = 24;
const MAX_OFFSET_HOURS = 18;

/**
 * The text as whole milliseconds since the epoch, or null. The seconds are taken exactly from the text, so no floor
 * is needed: the fraction is cut to its first three digits (padded to nine first, so `.5` is 500 ms).
 */
function epochMsOf(text: string): bigint | null {
  const match = DATE_TIME.exec(text);
  if (match === null) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const fraction = match[7] ?? "";
  const zone = match[8] ?? "";

  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  if (hour < 0 || hour >= SECONDS_PER_DAY_LIMIT) return null;
  if (minute < 0 || minute > 59) return null;
  if (second < 0 || second > 59) return null;

  const offsetMinutes = zone === "" || zone === "Z" ? 0 : offsetOf(zone);
  if (offsetMinutes === null) return null;

  const millis = Number(fraction.padEnd(9, "0").slice(0, 3));
  const secondsOfDay =
    hour * SECONDS_PER_HOUR + minute * SECONDS_PER_MINUTE + second;

  return (
    BigInt(daysFromCivil(year, month, day)) * MS_PER_DAY +
    BigInt(secondsOfDay) * MS_PER_SECOND +
    BigInt(millis) -
    BigInt(offsetMinutes) * MS_PER_MINUTE
  );
}

/** The offset of `±HH:MM` in minutes east of UTC, or null when it is out of the range a real offset may take. */
function offsetOf(zone: string): number | null {
  const sign = zone[0] === "-" ? -1 : 1;
  const hours = Number(zone.slice(1, 3));
  const minutes = Number(zone.slice(4, 6));
  if (hours < 0 || hours > MAX_OFFSET_HOURS) return null;
  if (minutes < 0 || minutes > 59) return null;
  if (hours === MAX_OFFSET_HOURS && minutes !== 0) return null;
  return sign * (hours * SECONDS_PER_MINUTE + minutes);
}

/** Whether [year] is a leap year in the proleptic Gregorian calendar, year 0 included. */
function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/** The number of days in [month] of [year]; [month] is 1 to 12. */
function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * The days from 1970-01-01 to [year]-[month]-[day], before 1970 too (Howard Hinnant's `days_from_civil`). The years
 * here are four digits, so every step is exact in a `number`.
 */
function daysFromCivil(year: number, month: number, day: number): number {
  const adjustedYear = month <= 2 ? year - 1 : year;
  const era = Math.floor(adjustedYear / 400);
  const yearOfEra = adjustedYear - era * 400;
  const dayOfYear =
    Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 +
    Math.floor(yearOfEra / 4) -
    Math.floor(yearOfEra / 100) +
    dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

/** The calendar date of the day with number [days] since 1970-01-01 (Hinnant's `civil_from_days`). */
function civilFromDays(days: number): {
  readonly year: number;
  readonly month: number;
  readonly day: number;
} {
  const shifted = days + 719468;
  const era = Math.floor(shifted / 146097);
  const dayOfEra = shifted - era * 146097;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36524) -
      Math.floor(dayOfEra / 146096)) /
      365,
  );
  const year = yearOfEra + era * 400;
  const dayOfYear =
    dayOfEra -
    (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const shiftedMonth = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * shiftedMonth + 2) / 5) + 1;
  const month = shiftedMonth < 10 ? shiftedMonth + 3 : shiftedMonth - 9;
  return { year: month <= 2 ? year + 1 : year, month, day };
}

/** [value] divided by [divisor], rounding towards negative infinity (BigInt's own `/` truncates towards zero). */
function floorDiv(value: bigint, divisor: bigint): bigint {
  const quotient = value / divisor;
  if (value % divisor === ZERO) return quotient;
  const negative = value < ZERO !== divisor < ZERO;
  return negative ? quotient - ONE : quotient;
}

/** [value] as decimal text, padded with zeros to [width] characters. */
function pad(value: number, width: number): string {
  return `${value}`.padStart(width, "0");
}

// ---------------------------------------------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------------------------------------------

/** The `Type` values the model knows, as the Kotlin table has them; anything else is `Other`. */
const ITEM_KINDS = new Map<string, ItemKind>([
  ["Movie", "Movie"],
  ["Series", "Series"],
  ["Season", "Season"],
  ["Episode", "Episode"],
  ["Video", "Video"],
  ["MusicVideo", "MusicVideo"],
  ["Folder", "Folder"],
  ["CollectionFolder", "Folder"],
  ["UserView", "Folder"],
]);

function itemKindOf(type: string | null): ItemKind {
  if (type === null) return "Other";
  return ITEM_KINDS.get(type) ?? "Other";
}

/** [text] as a canonical item id, or null: a braced or hyphenated form is normalised first. */
function itemIdOrNull(text: string | null): CanonicalId | null {
  if (text === null) return null;
  const normalised = normaliseId(text);
  return normalised === null ? null : canonicalIdOrNull(normalised);
}

/** A linked id (parent, series, season): null when absent, [WRONG] when it is text but not an id. */
function linkedId(text: string | null): CanonicalId | null | Wrong {
  if (text === null) return null;
  const id = itemIdOrNull(text);
  return id === null ? WRONG : id;
}

/**
 * One entry of a page as the model's item, or [WRONG] when it is not an object, its `Id` is not an id, or any field
 * it does send has the wrong type.
 */
function toMediaItem(raw: unknown): MediaItem | Wrong {
  if (!isRecord(raw)) return WRONG;

  const idText = raw["Id"];
  if (typeof idText !== "string") return WRONG;
  const id = itemIdOrNull(idText);
  if (id === null) return WRONG;

  const name = textField(raw, "Name");
  if (name === WRONG) return WRONG;
  const type = textField(raw, "Type");
  if (type === WRONG) return WRONG;
  const parentIdText = textField(raw, "ParentId");
  if (parentIdText === WRONG) return WRONG;
  const dateCreatedText = textField(raw, "DateCreated");
  if (dateCreatedText === WRONG) return WRONG;
  const premiereDateText = textField(raw, "PremiereDate");
  if (premiereDateText === WRONG) return WRONG;
  const officialRating = textField(raw, "OfficialRating");
  if (officialRating === WRONG) return WRONG;
  const seriesIdText = textField(raw, "SeriesId");
  if (seriesIdText === WRONG) return WRONG;
  const seasonIdText = textField(raw, "SeasonId");
  if (seasonIdText === WRONG) return WRONG;

  const parentId = linkedId(parentIdText);
  const seriesId = linkedId(seriesIdText);
  const seasonId = linkedId(seasonIdText);
  if (parentId === WRONG || seriesId === WRONG || seasonId === WRONG) {
    return WRONG;
  }

  const ticks = ticksField(raw, "RunTimeTicks");
  if (ticks === WRONG) return WRONG;
  const productionYear = wholeNumberField(raw, "ProductionYear");
  if (productionYear === WRONG) return WRONG;
  const seasonNumber = wholeNumberField(raw, "ParentIndexNumber");
  if (seasonNumber === WRONG) return WRONG;
  const episodeNumber = wholeNumberField(raw, "IndexNumber");
  if (episodeNumber === WRONG) return WRONG;

  const genres = textListField(raw, "Genres");
  if (genres === WRONG) return WRONG;
  const tags = textListField(raw, "Tags");
  if (tags === WRONG) return WRONG;
  const studios = studiosField(raw, "Studios");
  if (studios === WRONG) return WRONG;

  return {
    id,
    name: name ?? "",
    kind: itemKindOf(type),
    runtime: runtimeOf(ticks),
    parentId,
    dateCreated: createdAtOf(dateCreatedText),
    premiereDate: premiereDateOf(premiereDateText),
    productionYear,
    officialRating,
    genres,
    tags,
    studios,
    providerIds: providerIdsOf(raw["ProviderIds"]),
    seriesId,
    seasonId,
    seasonNumber,
    episodeNumber,
  };
}

/** A string field: the text, null when absent or null, [WRONG] for any other type. */
function textField(
  source: Record<string, unknown>,
  key: string,
): string | null | Wrong {
  const value = source[key];
  if (value === undefined || value === null) return null;
  return typeof value === "string" ? value : WRONG;
}

const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;

/** A count or position: a whole number from 0 to 2^31 - 1, null when absent, [WRONG] otherwise (a negative one is not a count). */
function countField(
  source: Record<string, unknown>,
  key: string,
): number | null | Wrong {
  const value = wholeNumberField(source, key);
  if (value === WRONG || value === null) return value;
  return value < 0 ? WRONG : value;
}

/** A whole-number field: the number, null when absent or null, [WRONG] for any other type or a fraction. */
function wholeNumberField(
  source: Record<string, unknown>,
  key: string,
): number | null | Wrong {
  const value = source[key];
  if (value === undefined || value === null) return null;
  // The Kotlin reads these as `Int`: a value outside 32 bits, a fraction or a literal such as `2e3` is not one.
  if (typeof value !== "number" || !Number.isInteger(value)) return WRONG;
  if (value < INT32_MIN || value > INT32_MAX) return WRONG;
  return value;
}

/**
 * A tick count: a whole number, null when absent or null, or when it is above `Number.MAX_SAFE_INTEGER` and so cannot
 * be trusted after `JSON.parse` rounded it. Any other type is [WRONG].
 */
function ticksField(
  source: Record<string, unknown>,
  key: string,
): number | null | Wrong {
  const value = source[key];
  if (value === undefined || value === null) return null;
  // A `Long` on the Kotlin side, so no 32-bit limit: but still a whole number.
  if (typeof value !== "number" || !Number.isInteger(value)) return WRONG;
  return value > Number.MAX_SAFE_INTEGER ? null : value;
}

/** An array-of-strings field: the strings, empty when absent or null, [WRONG] for any other shape. */
function textListField(
  source: Record<string, unknown>,
  key: string,
): readonly string[] | Wrong {
  const value = source[key];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return WRONG;
  const texts: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") return WRONG;
    texts.push(entry);
  }
  return texts;
}

/**
 * The cleaned studio names of a `Studios` field: empty when absent or null, [WRONG] unless the value is an array
 * whose entries are null or objects with a string `Name` (absent or null allowed).
 */
function studiosField(
  source: Record<string, unknown>,
  key: string,
): readonly string[] | Wrong {
  const value = source[key];
  if (value !== undefined && value !== null) {
    if (!Array.isArray(value)) return WRONG;
    for (const entry of value) {
      if (entry === null) continue;
      if (!isRecord(entry)) return WRONG;
      const name = entry["Name"];
      if (name !== undefined && name !== null && typeof name !== "string")
        return WRONG;
    }
  }
  return studiosOf(value);
}

// ---------------------------------------------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------------------------------------------

/** Whether [value] is a JSON object: not null, not an array, and not a primitive. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The own value of [key] on [record], read without indexing the object. [key] is server text, and a key named
 * `__proto__` must be an ordinary key rather than reach `Object.prototype`.
 */
function ownValue(record: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor === undefined ? undefined : (descriptor.value as unknown);
}
