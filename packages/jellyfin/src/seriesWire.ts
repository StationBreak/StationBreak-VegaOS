/**
 * The series and collection decoders of issue #8: the wire shape of a series page, of the by-id series read, of a
 * BoxSet page and of a BoxSet's members, and their mapping to the model (`SeriesInfo`, `CollectionInfo`,
 * `CollectionMember`).
 *
 * Ported from the Kotlin client (`SeriesDto`, `SeriesItemsDto`, `CollectionsDto`, `CollectionDto`,
 * `CollectionMembersDto`, `CollectionMemberDto`, `toSeriesInfo`, `toCollectionInfo`, `toCollectionMember`,
 * `MEMBER_KINDS`) and from the calls that read them (`librarySeries`, `seriesById`, `collections`,
 * `collectionMembers`).
 *
 * Decoding is deliberately strict about types, as `./itemWire` is: a field that is present with the wrong type fails
 * the whole page as `NotJellyfin`, because a silent default would put a wrong value in the cache, where it could
 * outlive every later good answer. Missing, null and unknown fields are fine. One place is deliberately lenient and
 * never fails a page: a `ProviderIds` that is not an object is an empty map. An `Id` that is text but not an id fails
 * the page, as in the Kotlin client: dropping one would silently change what the rules can match.
 *
 * `OfficialRating` is passed on exactly as the server sent it: null, `""` and `" "` are three values, and none is
 * trimmed. No server text ever reaches an error: the only failure is `{ kind: "NotJellyfin", causes: [] }`.
 */

import {
  canonicalIdOrNull,
  failure,
  normaliseId,
  ok,
} from "@stationbreak/core";
import type {
  CanonicalId,
  CollectionInfo,
  CollectionMember,
  CollectionMemberKind,
  CollectionMemberPage,
  CollectionPage,
  MediaServerError,
  SeriesInfo,
  SeriesPage,
  ServerResult,
} from "@stationbreak/core";
import { providerIdsOf, studiosOf } from "./itemWire";

/** The only failure these decoders produce; the shape is the port's `NotJellyfin` with no causes. */
const NOT_JELLYFIN: MediaServerError = { kind: "NotJellyfin", causes: [] };

/** A field that is present with the wrong type. Distinct from null (absent or null) and from every real value. */
const WRONG = Symbol("wrong");

type Wrong = typeof WRONG;

function pageFailure<T>(): ServerResult<T> {
  return failure(NOT_JELLYFIN);
}

// ---------------------------------------------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------------------------------------------

/** The part every `Items` page shares: the entries, and the two counts read beside them. */
interface PageBody {
  readonly rawItems: readonly unknown[];
  readonly totalCount: number | null;
  readonly startIndex: number;
}

/**
 * The shared frame of a page, or null when it is not one: the text must be JSON, the root an object with an `Items`
 * array, and `TotalRecordCount` and `StartIndex`, when present, whole numbers (a count is never negative). The entries
 * are returned unread, so each page decodes its own kind of entry.
 */
function readPage(text: string): PageBody | null {
  let root: unknown;
  try {
    root = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(root)) return null;

  const rawItems = root["Items"];
  if (!Array.isArray(rawItems)) return null;

  const totalCount = countField(root, "TotalRecordCount");
  if (totalCount === WRONG) return null;
  const startIndex = countField(root, "StartIndex");
  if (startIndex === WRONG) return null;

  return { rawItems, totalCount, startIndex: startIndex ?? 0 };
}

/**
 * One series page as the model's series (`GET /Items` with `includeItemTypes=Series`). The page fails as a whole
 * (`NotJellyfin`, no causes) when the frame is not a page, or when any entry is not an object with a usable `Id` or has
 * a field of the wrong type.
 */
export function decodeSeriesPage(text: string): ServerResult<SeriesPage> {
  const page = readPage(text);
  if (page === null) return pageFailure<SeriesPage>();

  const series: SeriesInfo[] = [];
  for (const raw of page.rawItems) {
    const entry = toSeriesInfo(raw);
    if (entry === WRONG) return pageFailure<SeriesPage>();
    series.push(entry);
  }

  return ok({
    startIndex: page.startIndex,
    totalCount: page.totalCount,
    series,
  });
}

/**
 * One series read by ID (`GET /Items/{id}?fields=`), or null when the answer is not a series: a by-ID read still
 * answers for something the list queries collapse away, so the `Type` is checked before anything else is read. An
 * answer that is not JSON, not an object, or a series with a field of the wrong type fails as `NotJellyfin`. A 404 is
 * the call's business, not this decoder's.
 */
export function decodeSeries(text: string): ServerResult<SeriesInfo | null> {
  let root: unknown;
  try {
    root = JSON.parse(text) as unknown;
  } catch {
    return failure(NOT_JELLYFIN);
  }
  if (!isRecord(root)) return failure(NOT_JELLYFIN);

  const type = textField(root, "Type");
  if (type === WRONG) return failure(NOT_JELLYFIN);
  if (type !== SERIES_TYPE) return ok(null);

  const series = toSeriesInfo(root);
  if (series === WRONG) return failure(NOT_JELLYFIN);
  return ok(series);
}

/**
 * One page of BoxSets as the model's collections (`GET /Items` with `includeItemTypes=BoxSet`). Only the `Id` and the
 * `Name` are read, so no other field can fail the page (`NO_EXTRAS`).
 */
export function decodeCollectionsPage(
  text: string,
): ServerResult<CollectionPage> {
  const page = readPage(text);
  if (page === null) return pageFailure<CollectionPage>();

  const collections: CollectionInfo[] = [];
  for (const raw of page.rawItems) {
    const entry = toCollectionInfo(raw);
    if (entry === WRONG) return pageFailure<CollectionPage>();
    collections.push(entry);
  }

  return ok({
    startIndex: page.startIndex,
    totalCount: page.totalCount,
    collections,
  });
}

/**
 * One page of a BoxSet's direct members as the model's members (`GET /Items?parentId=`, read for the ID and the type
 * only). An unknown type is `Other`, never an error: the sync decides what to do with it. The page fails as a whole
 * when an entry is not an object, its `Id` is not an id, or its `Type` is present and not text.
 */
export function decodeCollectionMembersPage(
  text: string,
): ServerResult<CollectionMemberPage> {
  const page = readPage(text);
  if (page === null) return pageFailure<CollectionMemberPage>();

  const members: CollectionMember[] = [];
  for (const raw of page.rawItems) {
    const entry = toCollectionMember(raw);
    if (entry === WRONG) return pageFailure<CollectionMemberPage>();
    members.push(entry);
  }

  return ok({
    startIndex: page.startIndex,
    totalCount: page.totalCount,
    members,
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Series
// ---------------------------------------------------------------------------------------------------------------

/** The only type the series calls ask for, and the only one the by-ID read accepts. */
const SERIES_TYPE = "Series";

/**
 * One entry of a series page as the model's series, or [WRONG] when it is not an object, its `Id` is not an id, or any
 * field it does send has the wrong type. The rating is passed on exactly as sent, never trimmed and never read as
 * null; the studios are cleaned as they enter the cache by [studiosOf].
 */
function toSeriesInfo(raw: unknown): SeriesInfo | Wrong {
  if (!isRecord(raw)) return WRONG;

  const id = idOf(raw);
  if (id === null) return WRONG;

  const name = textField(raw, "Name");
  if (name === WRONG) return WRONG;
  const officialRating = textField(raw, "OfficialRating");
  if (officialRating === WRONG) return WRONG;
  const genres = textListField(raw, "Genres");
  if (genres === WRONG) return WRONG;
  const tags = textListField(raw, "Tags");
  if (tags === WRONG) return WRONG;
  const studios = studiosField(raw, "Studios");
  if (studios === WRONG) return WRONG;

  return {
    id,
    name: name ?? "",
    officialRating,
    genres,
    tags,
    studios,
    providerIds: providerIdsOf(raw["ProviderIds"]),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------------------------------------------

/**
 * One entry of a BoxSet page as the model's collection, or [WRONG]. Only the `Id` and the `Name` are read: a BoxSet's
 * page carries no field the cache needs besides those two.
 */
function toCollectionInfo(raw: unknown): CollectionInfo | Wrong {
  if (!isRecord(raw)) return WRONG;

  const id = idOf(raw);
  if (id === null) return WRONG;

  const name = textField(raw, "Name");
  if (name === WRONG) return WRONG;

  return { id, name: name ?? "" };
}

/**
 * What a collection's member can be to the cache, as the Kotlin table has it. A `Map`, never an object indexed by a
 * server-supplied key: a `Type` named `__proto__` is an ordinary lookup that finds nothing.
 */
const MEMBER_KINDS = new Map<string, CollectionMemberKind>([
  ["Movie", "Movie"],
  ["Episode", "Episode"],
  ["Series", "Series"],
  ["Season", "Season"],
  ["BoxSet", "Collection"],
]);

/** The kind of a member's `Type`: anything the table does not know, and an absent type, is `Other`. */
function memberKindOf(type: string | null): CollectionMemberKind {
  if (type === null) return "Other";
  return MEMBER_KINDS.get(type) ?? "Other";
}

/**
 * One entry of a member page as the model's member, or [WRONG]: the item itself is never read, only its `Id` and its
 * `Type`.
 */
function toCollectionMember(raw: unknown): CollectionMember | Wrong {
  if (!isRecord(raw)) return WRONG;

  const id = idOf(raw);
  if (id === null) return WRONG;

  const type = textField(raw, "Type");
  if (type === WRONG) return WRONG;

  return { id, kind: memberKindOf(type) };
}

// ---------------------------------------------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------------------------------------------

/** The entry's `Id` as a canonical item id, or null when it is missing, not text, or text that is not an id. */
function idOf(source: Record<string, unknown>): CanonicalId | null {
  const text = source["Id"];
  if (typeof text !== "string") return null;
  return itemIdOrNull(text);
}

/** [text] as a canonical item id, or null: a braced or hyphenated form is normalised first. */
function itemIdOrNull(text: string): CanonicalId | null {
  const normalised = normaliseId(text);
  return normalised === null ? null : canonicalIdOrNull(normalised);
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
