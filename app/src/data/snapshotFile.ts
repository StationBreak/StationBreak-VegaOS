// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  canonicalId,
  crc32Update,
  CollectionNames,
  scheduleItemProblem,
  type CanonicalId,
  type RuleCollection,
  type RuleItem,
  type RuleSeries,
  type ScheduleItemKind,
} from "@stationbreak/core";
import type { Steps } from "@stationbreak/core";
import { MAX_ITEMS_TOTAL, MAX_SERIES_TOTAL } from "./serverSource";
import { LONG_MAX, type BuiltSnapshot } from "./snapshotBuilder";

// The library snapshot as text, for the file the app keeps between starts (the Fire app keeps the same facts in its Room cache:
// data/library `LibraryDatabase`, `LibraryDao`, `SeriesDao`, `CollectionDao`, read back into a `RuleSnapshot` by `ScheduleInputs`).
// It is what `buildSnapshot` made, after the engine's filters, so a start can plan from it without walking the server.
//
// Strict and versioned. One line per record, each a JSON array of a fixed shape, so a reader pauses between lines and a bad
// line is found where it is; the first line says the version, whose files these are (server and user), the libraries it was
// built from, and how many lines of each kind follow. 64-bit values (a runtime and a creation time in ms) are decimal strings.
// Anything that does not read is `invalid`: a wrong version, count, order, id, kind or value; an unknown field is a wrong shape.
// The file holds titles and ids: it is the app's own private storage and is never logged.
//
// Items, series and collections are in canonical-id order, as `buildSnapshot` makes them, and a file that is not is refused.
// `deletedAtMs` is not stored: a snapshot built from the server never has one.

/** The version this code writes and the only one it reads. */
export const SNAPSHOT_VERSION = 1;
/** The longest text written or read, in UTF-16 units: well over 10,000 items (about 300 each) and under what a stick holds easily. */
export const MAX_SNAPSHOT_CHARS = 16 * 1024 * 1024;
// Lines between two steps: `runAsync` pauses at least every 64 steps and when the time budget is spent, so this keeps the
// pauses to the budget's and not to the step count's.
const LINES_PER_STEP = 200;
const MAX_TIME_MS = 2n ** 52n;
const DECIMAL = /^-?(0|[1-9][0-9]{0,15})$/;
const WORD = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
const MAX_COLLECTIONS = 5_000;
const MAX_LIBRARIES = 64;

/** What a file holds: whose it is, the libraries it was built from (in the order they were built), and the snapshot. */
export interface StoredSnapshot {
  readonly server: string;
  readonly user: string;
  readonly libraries: readonly string[];
  readonly built: BuiltSnapshot;
}

export type SnapshotDecoded =
  | { readonly kind: "ok"; readonly snapshot: StoredSnapshot }
  | { readonly kind: "invalid" };

class Invalid extends Error {}

function bad(): never {
  throw new Invalid();
}

const KIND_CODE: Record<ScheduleItemKind, string> = {
  Movie: "M",
  Episode: "E",
};

/**
 * The text of `snapshot` for `server` and `user`, and its stamp, in steps (a pause is the driver's). The stamp is made from
 * the content (a CRC-32 and a length, as the days key's digests), so a fetch that found the library unchanged keeps it, as
 * the content generation does on Fire: the days kept from the last fetch still match if the app closes before it has kept
 * its own (#903). Never throws for a snapshot `buildSnapshot` made.
 */
export function* encodeSnapshotSteps(
  server: string,
  user: string,
  built: BuiltSnapshot,
): Steps<{ readonly text: string; readonly stamp: string }> {
  const { snapshot } = built;
  const header = {
    v: SNAPSHOT_VERSION,
    server,
    user,
    libraries: [...snapshot.libraries],
    synced: snapshot.collectionsSynced,
    fetched: built.fetched,
    dropped: built.dropped,
    items: snapshot.items.length,
    series: snapshot.series.size,
    collections: snapshot.collections.size,
  };
  const lines: string[] = [JSON.stringify(header)];
  let crc = crc32Update(0, lines[0]);
  let length = lines[0].length;
  let n = 0;
  // After each line: it goes into the stamp here, so no one step reads the whole text.
  const step = function* (): Steps<void> {
    const line = lines[lines.length - 1];
    crc = crc32Update(crc, line);
    length += line.length;
    if (++n % LINES_PER_STEP === 0) yield "snapshot-encode";
  };
  for (const row of snapshot.items) {
    const it = row.item;
    lines.push(
      JSON.stringify([
        it.id,
        KIND_CODE[it.kind],
        it.runtimeMs.toString(),
        it.createdAtMs.toString(),
        it.premiereDate,
        it.productionYear,
        it.seriesId,
        it.seasonNumber,
        it.episodeNumber,
        row.libraryId,
        row.seasonId,
        row.officialRating,
        row.genres,
        row.tags,
        row.studios,
        row.name,
        // The one optional column: left out by an item with none, and by a file written before it was kept.
        ...(row.providerIds?.size ? [[...row.providerIds]] : []),
      ]),
    );
    yield* step();
  }
  for (const s of snapshot.series.values()) {
    lines.push(
      JSON.stringify([
        s.id,
        s.officialRating,
        s.genres,
        s.tags,
        s.studios,
        s.name,
        [...s.providerIds],
      ]),
    );
    yield* step();
  }
  for (const c of snapshot.collections.values()) {
    lines.push(
      JSON.stringify([
        c.id,
        c.name,
        [...c.movies],
        [...c.episodes],
        [...c.series],
        [...c.seasons],
      ]),
    );
    yield* step();
  }
  const stamp = `${crc.toString(16).padStart(8, "0")}-${length}`;
  lines[0] = JSON.stringify({ ...header, stamp });
  return { text: lines.join("\n"), stamp };
}

/** `text` as a snapshot, in steps. Never throws: what does not read is `invalid`. */
export function* decodeSnapshotSteps(text: string): Steps<SnapshotDecoded> {
  try {
    if (text.length > MAX_SNAPSHOT_CHARS) return { kind: "invalid" };
    return yield* decode(text);
  } catch (e) {
    // `Invalid` is the reader's own refusal; anything else (a stack, a parse error) is a file that does not read too.
    void e;
    return { kind: "invalid" };
  }
}

function* decode(text: string): Steps<SnapshotDecoded> {
  const lines = text.split("\n");
  const head = object(JSON.parse(lines[0] ?? bad()));
  // `stamp` is the one optional field: a file written before the days were kept has none.
  const fields = Object.keys(head).sort().join();
  const base =
    "collections,dropped,fetched,items,libraries,series,server,synced,user,v";
  if (
    fields !== base &&
    fields !==
      "collections,dropped,fetched,items,libraries,series,server,stamp,synced,user,v"
  ) {
    bad();
  }
  const stamp = "stamp" in head ? stampText(head["stamp"]) : undefined;
  if (head["v"] !== SNAPSHOT_VERSION) bad();
  const server = plannerText(head["server"]);
  const user = plannerText(head["user"]);
  const libraries = idList(head["libraries"], MAX_LIBRARIES);
  if (new Set(libraries).size !== libraries.length) bad();
  const synced = head["synced"];
  if (typeof synced !== "boolean") bad();
  const fetched = count(head["fetched"], MAX_ITEMS_TOTAL * 64);
  const droppedIn = object(head["dropped"]);
  const dropped: Record<string, number> = {};
  for (const [reason, n] of Object.entries(droppedIn)) {
    if (!WORD.test(reason)) bad();
    dropped[reason] = count(n, MAX_ITEMS_TOTAL * 64);
  }
  const itemCount = count(head["items"], MAX_ITEMS_TOTAL);
  const seriesCount = count(head["series"], MAX_SERIES_TOTAL);
  const collectionCount = count(head["collections"], MAX_COLLECTIONS);
  if (lines.length !== 1 + itemCount + seriesCount + collectionCount) bad();

  const inLibraries = new Set<string>(libraries);
  let at = 1;
  let n = 0;
  const items: RuleItem[] = [];
  const names = new Map<string, string>();
  let last = "";
  for (let i = 0; i < itemCount; i++, at++) {
    const read = array(JSON.parse(lines[at]!));
    const row = read.length === 16 || read.length === 17 ? read : bad();
    const id = id32(row[0]);
    if (id <= last) bad();
    last = id;
    const kind = row[1] === "M" ? "Movie" : row[1] === "E" ? "Episode" : bad();
    const runtimeMs = bigDecimal(row[2]);
    const createdAtMs = bigDecimal(row[3]);
    if (runtimeMs <= 0n || runtimeMs > MAX_TIME_MS) bad();
    if (createdAtMs > MAX_TIME_MS || createdAtMs < -MAX_TIME_MS) bad();
    const premiereDate = strOrNull(row[4]);
    const productionYear = intOrNull(row[5]);
    const seriesId = idOrNull(row[6]);
    const seasonNumber = intOrNull(row[7]);
    const episodeNumber = intOrNull(row[8]);
    if (
      scheduleItemProblem(
        kind,
        premiereDate,
        productionYear,
        seriesId,
        seasonNumber,
        episodeNumber,
      ) !== null
    ) {
      bad();
    }
    const libraryId = id32(row[9]);
    if (!inLibraries.has(libraryId)) bad();
    const name = str(row[15]);
    items.push({
      item: {
        id,
        kind,
        runtimeMs,
        createdAtMs,
        deletedAtMs: null,
        premiereDate,
        productionYear,
        seriesId,
        seasonNumber,
        episodeNumber,
      },
      libraryId,
      seasonId: idOrNull(row[10]),
      officialRating: strOrNull(row[11]),
      genres: strList(row[12]),
      tags: strList(row[13]),
      studios: strList(row[14]),
      name,
      ...(row.length === 17 ? { providerIds: providerIdMap(row[16]) } : {}),
    });
    names.set(id, name);
    if (++n % LINES_PER_STEP === 0) yield "snapshot-decode";
  }

  const series = new Map<CanonicalId, RuleSeries>();
  last = "";
  for (let i = 0; i < seriesCount; i++, at++) {
    const row = tuple(JSON.parse(lines[at]!), 7);
    const id = id32(row[0]);
    if (id <= last) bad();
    last = id;
    const providerIds = providerIdMap(row[6]);
    series.set(id, {
      id,
      officialRating: strOrNull(row[1]),
      genres: strList(row[2]),
      tags: strList(row[3]),
      studios: strList(row[4]),
      name: str(row[5]),
      providerIds,
    });
    if (++n % LINES_PER_STEP === 0) yield "snapshot-decode";
  }

  const collections = new Map<CanonicalId, RuleCollection>();
  const collectionNames = new Map<CanonicalId, string>();
  last = "";
  for (let i = 0; i < collectionCount; i++, at++) {
    const row = tuple(JSON.parse(lines[at]!), 6);
    const id = id32(row[0]);
    if (id <= last) bad();
    last = id;
    const name = str(row[1]);
    collections.set(id, {
      id,
      name,
      movies: new Set(idList(row[2], MAX_ITEMS_TOTAL)),
      episodes: new Set(idList(row[3], MAX_ITEMS_TOTAL)),
      series: new Set(idList(row[4], MAX_SERIES_TOTAL)),
      seasons: new Set(idList(row[5], MAX_ITEMS_TOTAL)),
    });
    collectionNames.set(id, name);
    if (++n % LINES_PER_STEP === 0) yield "snapshot-decode";
  }

  return {
    kind: "ok",
    snapshot: {
      server,
      user,
      libraries,
      built: {
        snapshot: {
          cutoffMs: LONG_MAX,
          libraries: new Set(libraries),
          items,
          series,
          collections,
          collectionsSynced: synced,
        },
        names,
        collectionNames: new CollectionNames(collectionNames),
        fetched,
        dropped,
        ...(stamp === undefined ? {} : { stamp }),
      },
    },
  };
}

// Readers: each returns the value or refuses the file.
function providerIdMap(v: unknown): Map<string, string> {
  const ids = new Map<string, string>();
  for (const pair of array(v)) {
    const [k, value] = tuple(pair, 2);
    ids.set(str(k), str(value));
  }
  return ids;
}
function object(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return bad();
  return v as Record<string, unknown>;
}
function array(v: unknown): unknown[] {
  return Array.isArray(v) ? (v as unknown[]) : bad();
}
function tuple(v: unknown, length: number): unknown[] {
  const a = array(v);
  return a.length === length ? a : bad();
}
function str(v: unknown): string {
  return typeof v === "string" ? v : bad();
}
function strOrNull(v: unknown): string | null {
  return v === null ? null : str(v);
}
function strList(v: unknown): string[] {
  return array(v).map(str);
}
function intOrNull(v: unknown): number | null {
  if (v === null) return null;
  return typeof v === "number" && Number.isSafeInteger(v) ? v : bad();
}
function count(v: unknown, max: number): number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max
    ? v
    : bad();
}
function bigDecimal(v: unknown): bigint {
  return typeof v === "string" && DECIMAL.test(v) ? BigInt(v) : bad();
}
function id32(v: unknown): CanonicalId {
  return canonicalId(str(v));
}
function idOrNull(v: unknown): CanonicalId | null {
  return v === null ? null : id32(v);
}
function idList(v: unknown, max: number): CanonicalId[] {
  const a = array(v);
  if (a.length > max) bad();
  return a.map(id32);
}
function stampText(v: unknown): string {
  return typeof v === "string" && /^[0-9A-Za-z._-]{1,64}$/.test(v) ? v : bad();
}
function plannerText(v: unknown): string {
  return id32(v);
}
