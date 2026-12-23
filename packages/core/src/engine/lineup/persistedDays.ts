// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { crc32Update } from "../../primitives/crc32";
import { fromBase64, toBase64 } from "../../kids/lock/pinHash";
import {
  canonicalIdOrNull,
  FilmCollections,
  scheduleItemGroupId,
  scheduleItemProblem,
  type CanonicalId,
  type ScheduleItem,
  type ScheduleItemKind,
} from "../../model/types";
import {
  MAX_EPOCH_MS,
  MAX_GRACE_MS,
  MAX_WEIGHT,
  MIN_WEIGHT,
  TITLE_KEEPS_NONE,
  TITLE_WEIGHTS_NONE,
  titleKeepsOf,
  type TitleKeeps,
  titleWeightsEntries,
  titleWeightsOf,
  type TitleWeights,
} from "../../model/schedule";
import { EXTRAS_VERSION_NAME } from "../extrasFilter";
import { GROWN_UP_HOLD_VERSION_NAME } from "../grownUpHold";
import { KID_HOLD_VERSION_NAME } from "../kidHold";
import { runAsync, type StepOptions, type Steps } from "../stepping";
import {
  HIDDEN_REASONS,
  type ChannelDay,
  type HiddenReason,
  type Scheduled,
  type StoredDay,
} from "./channelDays";
import { CurationTables } from "./curationTables";

// The built days kept on disk across processes (the reference's `PersistedDays.kt`, `DaySnapshotCodec.kt` and the `DayStore`
// port of `core:domain`, #480 there), so that a new process starts from the day the last one built instead of building it
// cold (here about 100 s on a Fire TV Stick). The days are a pure function of the lineup, the library snapshot and the code
// (ADR-0002), so a file is used only when its key equals the key of the build it replaces, and that key holds every one of
// them (`DayKey`, `PersistedDays.keyOf`). Anything that does not match, a missing, torn, corrupt or checksum-failing file, or a
// read fault, is a miss: the caller builds as usual, and `report` is told why.
//
// What is kept is the result of the day build, not its input: per channel, the day pool, the film-to-collection map, why the
// day is empty, the weights of a curated day and the titles at home on the channel. The channel, its name, settings, epoch and ceiling come from the lineup,
// which the key pins; a restored day equals the built one (`dayRestorer`). A file holds item IDs, runtimes, dates, years and
// episode numbers, the account's IDs and the chosen library IDs: no title, name, token or URL.
//
// What differs from the reference, on purpose:
// - The file is text lines, not one JSON document, and is read and written in steps (`Steps`), a pause between lines: a
//   100-channel file is about a megabyte and a half, and the JS thread may not be held for it. A 64-bit value (a runtime, a
//   time, a cut-off, an epoch number) is a decimal string, as CONVENTIONS.md has it.
// - The reference's `generation` (the library's content generation, which this app has not) is `stamp`: what the library
//   snapshot kept beside the days says it is (`StoredSnapshot.stamp`); a days file made from another snapshot misses.
// - `app` is the app's version (there is no install time to read on Vega), so a release never reads days another release
//   made; the holds' versions are in the key too.
// - The key's `inputs` and `curation` are a CRC-32 and a length of their text (the reference's are SHA-256): the platform has
//   neither, and a key that collides only shows a day of the same lineup until the refresh behind the screen replaces it.
// - A day keeps no repair record: this app's `ChannelDay` has none.
// - A file's name is `<earliest>_<latest>_<number of cut-offs>`, no hash; the store lists its names in an index.

/** The format of the file this code writes and the only one it reads. */
export const DAY_FILE_VERSION = 3;

/**
 * The holds a kid and a grown-up channel's pools are narrowed by (ADR-0019, ADR-0020), the extras, and the curation that cuts
 * a curated starter's pool (spec 23): a rename of one is a new key, so every held day is built again once.
 */
export const DAY_HOLDS: readonly string[] = [
  KID_HOLD_VERSION_NAME,
  GROWN_UP_HOLD_VERSION_NAME,
  EXTRAS_VERSION_NAME,
  CurationTables.VERSION_NAME,
];

/**
 * How many sets of cut-offs are kept per account: today's and the next day's. With one day start that is two sets; a lineup
 * with a channel on a second day start has two "next" sets ahead of today's, so three are kept, and today's is never pushed
 * out by the days ahead of it.
 */
export const KEEP = 3;

/**
 * How far ahead of a set just written another set's earliest cut-off can be and still be a real day: the longest epoch and
 * the longest grace. A set further ahead was written under a clock that was wrong.
 */
export const FUTURE_MS: bigint = MAX_EPOCH_MS + MAX_GRACE_MS;

const MAX_TIME_MS = 2n ** 52n;
/** The most items in one line of the item table: a line is parsed whole, so this bounds the work between two pauses. */
const ITEMS_PER_LINE = 256;
/** Characters of the file read by one step of the checksum. */
const CRC_SLICE = 32_768;
/** The longest header line read: a key is a few kilobytes even for a few hundred channels. */
const MAX_HEADER = 256 * 1024;
/** The largest file read or written, in characters (`MAX_BYTES` of the reference's `FileDayStore`). */
const MAX_DAY_CHARS = 16 * 1024 * 1024;

/** Why the days on disk were not used: no file, a file that won't read, or the first part of the key that moved. */
export type DaySnapshotMiss =
  | "Absent"
  | "Unreadable"
  | "Format"
  | "App"
  | "Holds"
  | "Account"
  | "Libraries"
  | "Snapshot"
  | "Catalog"
  | "Offset"
  | "Lineup"
  | "Cutoffs"
  | "Channels";

/** What became of one read or write of the days on disk. Numbers and a closed reason only: safe to log. */
export type DaySnapshotEvent =
  | { readonly kind: "Hit"; readonly chars: number; readonly ms: number }
  | { readonly kind: "Miss"; readonly reason: DaySnapshotMiss }
  | { readonly kind: "Saved"; readonly chars: number; readonly ms: number }
  | { readonly kind: "SaveFailed" };

/** Whose days: the planner IDs of the server and the user. */
export interface DayAccount {
  readonly server: string;
  readonly user: string;
}

/** What the store holds under a name (the reference's `StoredBytes`). */
export type StoredText =
  | { readonly kind: "absent" }
  | { readonly kind: "failed" }
  | { readonly kind: "present"; readonly text: string };

/**
 * The port to the days kept on disk (the reference's `DayStore`): a few opaque files per account. It knows nothing of their
 * format. They are a cache: losing one only costs a build. A name is lower-case letters, digits, `_` and `-`.
 */
export interface DayStore {
  read(account: DayAccount, name: string): Promise<StoredText>;
  /** Replaces the file; true when the new text was stored. Never throws for a storage fault. */
  write(account: DayAccount, name: string, text: string): Promise<boolean>;
  /** The names of the account's files; empty when it has none. Never throws for a storage fault. */
  names(account: DayAccount): Promise<string[]>;
  /** Removes the file. True when it is gone. Never throws for a storage fault. */
  delete(account: DayAccount, name: string): Promise<boolean>;
}

/** Everything a set of built days depends on, as the header of its file (numbers, IDs and digests only). */
export interface DayKey {
  readonly format: number;
  readonly app: string;
  readonly holds: readonly string[];
  readonly server: string;
  readonly user: string;
  readonly libraries: readonly string[];
  readonly stamp: string;
  readonly catalog: number;
  readonly utcOffsetMinutes: number;
  readonly inputs: string;
  readonly curation: string;
  readonly cutoffs: readonly string[];
  readonly channels: readonly string[];
  readonly days: readonly string[];
}

const same = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** The first part of `a` that `b` does not share, in `DaySnapshotMiss`'s order; null when equal. */
export function firstDifference(a: DayKey, b: DayKey): DaySnapshotMiss | null {
  const checks: [DaySnapshotMiss, boolean][] = [
    ["Format", a.format === b.format],
    ["App", a.app === b.app],
    ["Holds", same(a.holds, b.holds)],
    ["Account", a.server === b.server && a.user === b.user],
    ["Libraries", same(a.libraries, b.libraries)],
    ["Snapshot", a.stamp === b.stamp],
    ["Catalog", a.catalog === b.catalog],
    ["Offset", a.utcOffsetMinutes === b.utcOffsetMinutes],
    ["Lineup", a.inputs === b.inputs && a.curation === b.curation],
    ["Cutoffs", same(a.cutoffs, b.cutoffs)],
    ["Channels", same(a.channels, b.channels) && same(a.days, b.days)],
  ];
  return checks.find(([, equal]) => !equal)?.[0] ?? null;
}

/** A digest of `text` for a key: its CRC-32 and its length (see the note at the top on why not SHA-256). */
export function digestOf(text: string): string {
  return `${crc32Update(0, text).toString(16).padStart(8, "0")}-${text.length}`;
}

// The key's order of the channels, and the file's: by ID, so a renumber that changes no day keeps the file.
function inKeyOrder(scheduled: readonly Scheduled[]): Scheduled[] {
  return [...scheduled].sort((a, b) =>
    a.channel.id.value < b.channel.id.value ? -1 : 1,
  );
}

/** The inputs of `PersistedDays.keyOf`. */
export interface DayKeyInputs {
  readonly account: DayAccount;
  readonly libraries: readonly string[];
  readonly stamp: string;
  readonly utcOffsetMinutes: number;
  /** `digestOf(lineupDayInputs(...))`. */
  readonly inputs: string;
  readonly catalog: number;
  readonly scheduled: readonly Scheduled[];
}

// ---------------------------------------------------------------------------------------------------------------
// The file
// ---------------------------------------------------------------------------------------------------------------

/**
 * The file of one set of built days: a header line (compact JSON: the format, a CRC-32 and the `DayKey`), a newline, and the
 * body, one JSON value per line: the tables (series, collections and titles; how many item lines and days follow), the item
 * lines (the distinct `ScheduleItem`s of all the pools, in canonical-ID order, 256 to a line) and one line per scheduled
 * channel in the key's order (by channel ID): its ID, its day pool and why the day is empty if it is, its film map,
 * weights and keeps (a rules format 6 curated day's period needs them; caps are decimal strings).
 * A day pool is in canonical-ID order, so it is written as the set of table rows it holds (a bitset, base64): a few
 * kilobytes per channel however large the pool; a pool in any other order as its row numbers, so the order is kept whatever it
 * is. An item's fields are all kept, since the layout reads them all; a series ID is an index into a table of them.
 *
 * The checksum covers the key (as this codec writes it) and the body, and is checked before the key is compared or the body
 * decoded, so a flipped digit anywhere (a runtime, a date, a bit of a pool) is an unreadable file, never another key's match or a
 * different schedule. A file for other inputs is never decoded. Any change to what is written bumps `DAY_FILE_VERSION`; a file of
 * another format number (older or newer) is never decoded: its header says so.
 */
class Unreadable extends Error {}

const bad = (): never => {
  throw new Unreadable();
};

const KIND_MOVIE = 0;
const KIND_EPISODE = 1;
const DECIMAL = /^-?(0|[1-9][0-9]{0,18})$/;
const LINE = "\n";

const kindCode = (kind: ScheduleItemKind): number =>
  kind === "Movie" ? KIND_MOVIE : KIND_EPISODE;

// A row of a table of `size` rows, or a fault: never a negative, fractional or past-the-end index.
function rowIn(row: unknown, size: number): number {
  if (
    typeof row !== "number" ||
    !Number.isInteger(row) ||
    row < 0 ||
    row >= size
  ) {
    return bad();
  }
  return row;
}

const decimal = (value: unknown): bigint =>
  typeof value === "string" && DECIMAL.test(value) ? BigInt(value) : bad();

function idOf(value: unknown): CanonicalId {
  const id = typeof value === "string" ? canonicalIdOrNull(value) : null;
  return id ?? bad();
}

const orNull = <T>(value: unknown, read: (v: unknown) => T): T | null =>
  value === null ? null : read(value);

function intOrNull(value: unknown): number | null {
  if (value === null) return null;
  return typeof value === "number" && Number.isSafeInteger(value)
    ? value
    : bad();
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function parseLine(text: string): unknown {
  return JSON.parse(text) as unknown;
}

// An item as one table row: [id, kind, runtimeMs, createdAtMs, deletedAtMs, premiereDate, productionYear, series row,
// season, episode]. 64-bit values are decimal strings.
function itemRowText(
  item: ScheduleItem,
  seriesRow: (id: CanonicalId) => number,
): string {
  return JSON.stringify([
    item.id,
    kindCode(item.kind),
    item.runtimeMs.toString(),
    item.createdAtMs.toString(),
    item.deletedAtMs === null ? null : item.deletedAtMs.toString(),
    item.premiereDate,
    item.productionYear,
    item.seriesId === null ? null : seriesRow(item.seriesId),
    item.seasonNumber,
    item.episodeNumber,
  ]);
}

function itemOfRow(row: unknown, series: readonly CanonicalId[]): ScheduleItem {
  if (!isArray(row) || row.length !== 10) return bad();
  const kind: ScheduleItemKind =
    row[1] === KIND_MOVIE
      ? "Movie"
      : row[1] === KIND_EPISODE
        ? "Episode"
        : bad();
  const premiereDate =
    row[5] === null ? null : typeof row[5] === "string" ? row[5] : bad();
  const seriesRow = row[7] === null ? null : rowIn(row[7], series.length);
  const item: ScheduleItem = {
    id: idOf(row[0]),
    kind,
    runtimeMs: decimal(row[2]),
    createdAtMs: decimal(row[3]),
    deletedAtMs: orNull(row[4], decimal),
    premiereDate,
    productionYear: intOrNull(row[6]),
    seriesId: seriesRow === null ? null : series[seriesRow],
    seasonNumber: intOrNull(row[8]),
    episodeNumber: intOrNull(row[9]),
  };
  // The layout reads these (`buildDay` refuses a time outside them): a file that holds one is refused here, not at the layout.
  for (const time of [item.createdAtMs, item.deletedAtMs]) {
    if (time !== null && (time > MAX_TIME_MS || time < -MAX_TIME_MS))
      return bad();
  }
  const problem = scheduleItemProblem(
    item.kind,
    item.premiereDate,
    item.productionYear,
    item.seriesId,
    item.seasonNumber,
    item.episodeNumber,
  );
  return problem === null ? item : bad();
}

const isAscending = (rows: readonly number[]): boolean =>
  rows.every((row, i) => i === 0 || rows[i - 1] < row);

// The bytes of the set of `rows` (ascending), bit i of byte i / 8 for row i, trailing zero bytes left off.
function bitsOf(rows: readonly number[]): Uint8Array {
  const bytes = new Uint8Array(
    rows.length === 0 ? 0 : (rows[rows.length - 1] >> 3) + 1,
  );
  for (const row of rows) bytes[row >> 3] |= 1 << (row & 7);
  return bytes;
}

function rowsOfBits(bytes: Uint8Array, tableSize: number): number[] {
  if (bytes.length > 0 && bytes[bytes.length - 1] === 0) return bad();
  const rows: number[] = [];
  for (let at = 0; at < bytes.length; at++) {
    for (let bit = 0; bit < 8 && bytes[at] !== 0; bit++) {
      if (bytes[at] & (1 << bit)) rows.push(at * 8 + bit);
    }
  }
  if (rows.length > 0 && rows[rows.length - 1] >= tableSize) return bad();
  return rows;
}

/** One line of a day in the file: the channel it is for and what the day kept. */
interface DayLine {
  readonly c: string;
  readonly bits?: string;
  readonly rows?: readonly number[];
  readonly hidden?: HiddenReason;
  readonly films?: readonly (readonly [number, number])[];
  readonly weights?: readonly (readonly [number, number])[];
  readonly keeps?: readonly (readonly [number, string])[];
  /** The titles at home on the channel, as rows of the title table, ascending by title ID. */
  readonly homes?: readonly number[];
}

/**
 * The file of `days`, built under `key`: one day per channel of the key, in the key's order, or it throws. In steps, a pause
 * allowed after each line.
 */
export function* encodeDaysSteps(
  key: DayKey,
  days: readonly ChannelDay[],
): Steps<string> {
  if (
    days.length !== key.channels.length ||
    days.some((d, i) => d.channel.id.value !== key.channels[i])
  ) {
    throw new Error("The days are in the key's order");
  }
  // The series, the collections and the titles of the weights, keeps and homes, each in the order they are first met.
  const seriesRows = new Map<CanonicalId, number>();
  const collectionRows = new Map<CanonicalId, number>();
  const titleRows = new Map<CanonicalId, number>();
  const rowFor = (table: Map<CanonicalId, number>, id: CanonicalId): number => {
    let row = table.get(id);
    if (row === undefined) {
      row = table.size;
      table.set(id, row);
    }
    return row;
  };
  // The distinct items (an ID held at two cut-offs in two versions keeps both), in canonical-ID order, by their row text.
  const textOfItem = new Map<ScheduleItem, string>();
  const itemsByText = new Map<string, ScheduleItem>();
  let met = 0;
  for (const day of days) {
    for (const item of day.pool) {
      if (!textOfItem.has(item)) {
        const text = itemRowText(item, (id) => rowFor(seriesRows, id));
        textOfItem.set(item, text);
        itemsByText.set(text, item);
      }
    }
    if (++met % 4 === 0) yield "days-encode-items";
  }
  const table = [...itemsByText.entries()].sort(([ta, a], [tb, b]) =>
    a.id !== b.id ? (a.id < b.id ? -1 : 1) : ta < tb ? -1 : 1,
  );
  const rowOfText = new Map<string, number>();
  table.forEach(([text], row) => rowOfText.set(text, row));
  yield "days-encode-table";

  const dayLines: string[] = [];
  for (const day of days) {
    const rows = day.pool.map((item) => rowOfText.get(textOfItem.get(item)!)!);
    const line: DayLine = {
      c: day.channel.id.value,
      ...(isAscending(rows) ? { bits: toBase64(bitsOf(rows)) } : { rows }),
      ...(day.hidden === null ? {} : { hidden: day.hidden }),
      ...(day.films.isEmpty
        ? {}
        : {
            films: day.films.entries.map(([film, collection]) => {
              const item = day.pool.find((p) => p.id === film);
              if (item === undefined) {
                throw new Error("A film of the map is in the day's pool");
              }
              return [
                rowOfText.get(textOfItem.get(item)!)!,
                rowFor(collectionRows, collection),
              ] as const;
            }),
          }),
      ...(day.weights.byTitle.size === 0
        ? {}
        : {
            weights: titleWeightsEntries(day.weights).map(
              ([title, weight]) => [rowFor(titleRows, title), weight] as const,
            ),
          }),
      ...(day.keeps === undefined || day.keeps.byTitle.size === 0
        ? {}
        : {
            keeps: [...day.keeps.byTitle]
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(
                ([title, cap]) =>
                  [rowFor(titleRows, title), cap.toString()] as const,
              ),
          }),
      ...(day.homed.size === 0
        ? {}
        : {
            homes: [...day.homed].sort().map((id) => rowFor(titleRows, id)),
          }),
    };
    dayLines.push(JSON.stringify(line));
    yield "days-encode-day";
  }

  const body: string[] = [
    JSON.stringify({
      series: [...seriesRows.keys()],
      collections: [...collectionRows.keys()],
      titles: [...titleRows.keys()],
      items: table.length,
      days: dayLines.length,
    }),
  ];
  for (let at = 0; at < table.length; at += ITEMS_PER_LINE) {
    body.push(
      `[${table
        .slice(at, at + ITEMS_PER_LINE)
        .map(([text]) => text)
        .join(",")}]`,
    );
    yield "days-encode-items";
  }
  body.push(...dayLines);

  let crc = crc32Update(0, JSON.stringify(key));
  for (let i = 0; i < body.length; i++) {
    crc = crc32Update(crc, (i === 0 ? "" : LINE) + body[i]);
    if (i % 8 === 7) yield "days-encode-crc";
  }
  const header = JSON.stringify({ format: DAY_FILE_VERSION, crc, key });
  return [header, ...body].join(LINE);
}

/** What the header of a file says, and where its body starts. */
export type DayHeader =
  | { readonly kind: "read"; readonly key: DayKey; readonly bodyAt: number }
  | { readonly kind: "otherFormat" };

const KEY_FIELDS =
  "app,catalog,channels,cutoffs,days,format,holds,inputs,curation,libraries,server,stamp,user,utcOffsetMinutes"
    .split(",")
    .sort()
    .join();

function stringList(value: unknown, max = 100_000): string[] {
  if (!isArray(value) || value.length > max) return bad();
  return value.map((v) => (typeof v === "string" ? v : bad()));
}

function keyOfJson(value: unknown): DayKey {
  if (!isObject(value) || Object.keys(value).sort().join() !== KEY_FIELDS) {
    return bad();
  }
  const text = (v: unknown): string => (typeof v === "string" ? v : bad());
  const whole = (v: unknown): number =>
    typeof v === "number" && Number.isSafeInteger(v) ? v : bad();
  return {
    format: whole(value["format"]),
    app: text(value["app"]),
    holds: stringList(value["holds"]),
    server: text(value["server"]),
    user: text(value["user"]),
    libraries: stringList(value["libraries"]),
    stamp: text(value["stamp"]),
    catalog: whole(value["catalog"]),
    utcOffsetMinutes: whole(value["utcOffsetMinutes"]),
    inputs: text(value["inputs"]),
    curation: text(value["curation"]),
    cutoffs: stringList(value["cutoffs"]),
    channels: stringList(value["channels"]),
    days: stringList(value["days"]),
  };
}

/**
 * Reads the header line of `text` and checks the checksum over its key and the body, in steps. Throws for a header that cannot
 * be read (torn, corrupt or too long) and for a file that does not match its checksum; says `otherFormat`, without reading
 * further, for a file of another format number.
 */
export function* readHeaderSteps(text: string): Steps<DayHeader> {
  const end = text.indexOf(LINE);
  if (end < 0 || end > MAX_HEADER) return bad();
  const root = parseLine(text.slice(0, end));
  if (!isObject(root)) return bad();
  if (root["format"] !== DAY_FILE_VERSION) return { kind: "otherFormat" };
  if (Object.keys(root).sort().join() !== "crc,format,key") return bad();
  const crc = root["crc"];
  const key = keyOfJson(root["key"]);
  if (typeof crc !== "number" || !Number.isSafeInteger(crc)) return bad();
  // The key as this code writes it, then the body from the first line on.
  let sum = crc32Update(0, JSON.stringify(key));
  for (let at = end + 1; at < text.length; at += CRC_SLICE) {
    sum = crc32Update(sum, text.slice(at, at + CRC_SLICE));
    yield "days-crc";
  }
  if (sum !== crc) return bad();
  return { kind: "read", key, bodyAt: end + 1 };
}

/** One day of a file: the ID of the channel it is for and what it kept. */
export interface StoredDayOfFile {
  readonly channel: string;
  readonly stored: StoredDay;
}

function weightsOfLine(
  line: Record<string, unknown>,
  titles: readonly CanonicalId[],
  pool: readonly ScheduleItem[],
): TitleWeights {
  const pairs = line["weights"];
  if (pairs === undefined) return TITLE_WEIGHTS_NONE;
  if (!isArray(pairs)) return bad();
  const aired = new Set<CanonicalId>(pool.map(scheduleItemGroupId));
  const map = new Map<CanonicalId, number>();
  for (const pair of pairs) {
    if (!isArray(pair) || pair.length !== 2) return bad();
    const title = titles[rowIn(pair[0], titles.length)];
    const weight = pair[1];
    const sound =
      typeof weight === "number" &&
      Number.isInteger(weight) &&
      weight >= MIN_WEIGHT &&
      weight <= MAX_WEIGHT &&
      aired.has(title);
    if (!sound || map.has(title)) return bad();
    map.set(title, weight);
  }
  return titleWeightsOf(map);
}

// The day's keeps: each a series of the table, once, at a cap of 1 ms or more. Not tied to the day pool: the window can
// drop every episode of a series that still has a cap.
function keepsOfLine(
  line: Record<string, unknown>,
  titles: readonly CanonicalId[],
): TitleKeeps {
  const pairs = line["keeps"];
  if (pairs === undefined) return TITLE_KEEPS_NONE;
  if (!isArray(pairs)) return bad();
  const map = new Map<CanonicalId, bigint>();
  for (const pair of pairs) {
    if (!isArray(pair) || pair.length !== 2) return bad();
    const title = titles[rowIn(pair[0], titles.length)];
    const cap = decimal(pair[1]);
    if (cap < 1n || map.has(title)) return bad();
    map.set(title, cap);
  }
  return titleKeepsOf(map);
}

// The day's home set: each a title of the table, once, that the day airs.
function homesOfLine(
  line: Record<string, unknown>,
  titles: readonly CanonicalId[],
  pool: readonly ScheduleItem[],
): ReadonlySet<CanonicalId> {
  const rows = line["homes"];
  if (rows === undefined) return new Set();
  if (!isArray(rows)) return bad();
  const aired = new Set<CanonicalId>(pool.map(scheduleItemGroupId));
  const homed = new Set<CanonicalId>();
  for (const row of rows) {
    const title = titles[rowIn(row, titles.length)];
    if (!aired.has(title) || homed.has(title)) return bad();
    homed.add(title);
  }
  return homed;
}

// The map of a day: every entry is a movie of the day's own pool, once, under a collection of the table. Anything else is a
// fault, so a file whose checksum is right still never schedules a film the channel does not hold.
function filmsOfLine(
  line: Record<string, unknown>,
  items: readonly ScheduleItem[],
  pool: readonly ScheduleItem[],
  collections: readonly CanonicalId[],
): FilmCollections {
  const pairs = line["films"];
  if (pairs === undefined) return FilmCollections.of(new Map());
  if (!isArray(pairs)) return bad();
  const movies = new Set<CanonicalId>(
    pool.filter((p) => p.kind === "Movie").map((p) => p.id),
  );
  const map = new Map<CanonicalId, CanonicalId>();
  for (const pair of pairs) {
    if (!isArray(pair) || pair.length !== 2) return bad();
    const film = items[rowIn(pair[0], items.length)];
    const collection = collections[rowIn(pair[1], collections.length)];
    if (film.kind !== "Movie" || !movies.has(film.id) || map.has(film.id)) {
      return bad();
    }
    map.set(film.id, collection);
  }
  return FilmCollections.of(map);
}

const DAY_KEYS = new Set([
  "c",
  "bits",
  "rows",
  "hidden",
  "films",
  "weights",
  "keeps",
  "homes",
]);

function poolOfLine(
  line: Record<string, unknown>,
  items: readonly ScheduleItem[],
): ScheduleItem[] {
  const rows = line["rows"];
  const bits = line["bits"];
  if (rows !== undefined && bits === undefined) {
    if (!isArray(rows)) return bad();
    return rows.map((row) => items[rowIn(row, items.length)]);
  }
  if (bits !== undefined && rows === undefined) {
    const bytes = fromBase64(bits);
    if (bytes === null) return bad();
    return rowsOfBits(bytes, items.length).map((row) => items[row]);
  }
  return bad();
}

/**
 * Reads the body of `text` after `header` (which checked it), in steps: each channel's day, in the key's order. Throws for a
 * body that cannot be read, or that does not hold `count` days.
 */
export function* readBodySteps(
  text: string,
  header: Extract<DayHeader, { kind: "read" }>,
  count: number,
): Steps<StoredDayOfFile[]> {
  const lines = text.slice(header.bodyAt).split(LINE);
  const head = parseLine(lines[0]);
  if (
    !isObject(head) ||
    Object.keys(head).sort().join() !== "collections,days,items,series,titles"
  ) {
    return bad();
  }
  const series = stringList(head["series"]).map(idOf);
  const collections = stringList(head["collections"]).map(idOf);
  const titles = stringList(head["titles"]).map(idOf);
  const itemCount = head["items"];
  const dayCount = head["days"];
  if (
    typeof itemCount !== "number" ||
    !Number.isSafeInteger(itemCount) ||
    itemCount < 0 ||
    dayCount !== count
  ) {
    return bad();
  }
  const itemLines = Math.ceil(itemCount / ITEMS_PER_LINE);
  if (lines.length !== 1 + itemLines + count) return bad();
  yield "days-decode-tables";
  // An item is made once, however many pools hold it.
  const items: ScheduleItem[] = [];
  for (let at = 1; at <= itemLines; at++) {
    const chunk = parseLine(lines[at]);
    if (!isArray(chunk)) return bad();
    for (const row of chunk) items.push(itemOfRow(row, series));
    yield "days-decode-items";
  }
  if (items.length !== itemCount) return bad();
  const days: StoredDayOfFile[] = [];
  for (let at = 1 + itemLines; at < lines.length; at++) {
    const line = parseLine(lines[at]);
    if (!isObject(line) || !Object.keys(line).every((k) => DAY_KEYS.has(k))) {
      return bad();
    }
    const channel = line["c"];
    if (typeof channel !== "string") return bad();
    const pool = poolOfLine(line, items);
    const hidden = line["hidden"];
    days.push({
      channel,
      stored: {
        pool,
        films: filmsOfLine(line, items, pool, collections),
        weights: weightsOfLine(line, titles, pool),
        keeps: keepsOfLine(line, titles),
        homed: homesOfLine(line, titles, pool),
        hidden:
          hidden === undefined
            ? null
            : (HIDDEN_REASONS.find((reason) => reason === hidden) ?? bad()),
      },
    });
    yield "days-decode-day";
  }
  return days;
}

// ---------------------------------------------------------------------------------------------------------------
// The days on disk
// ---------------------------------------------------------------------------------------------------------------

/** A file's name: `<earliest>_<latest>_<number of cut-offs>`. */
export function nameOf(key: DayKey): string {
  return `${key.cutoffs[0]}_${key.cutoffs[key.cutoffs.length - 1]}_${key.cutoffs.length}`;
}

// The earliest and latest cut-off a file name gives, or null for a name that is not one of `nameOf`'s.
function spanOf(name: string): [bigint, bigint] | null {
  const parts = name.split("_");
  if (parts.length !== 3 || !parts.every((p) => DECIMAL.test(p))) return null;
  return [BigInt(parts[0]), BigInt(parts[1])];
}

/**
 * The built days kept on disk (the reference's `PersistedDays`): `load` gives them back when the file's key is the key of the
 * build they replace, `save` writes a build's days and deletes the account's files of sets that are no longer wanted: all but
 * the `KEEP` latest, and any whose earliest cut-off lies further ahead of the set just written than a day can be (`FUTURE_MS`:
 * a clock that was wrong when it was written). A key whose write failed once (too big, or a fault) is not encoded again in this
 * process. `disabled()` keeps nothing and finds nothing.
 */
export class PersistedDays {
  // The keys whose write failed in this process: they are not encoded again.
  private readonly failed = new Set<string>();

  constructor(
    private readonly store: DayStore,
    private readonly appBuild: string,
    private readonly report: (event: DaySnapshotEvent) => void = () =>
      undefined,
    private readonly holds: readonly string[] = DAY_HOLDS,
    readonly enabled: boolean = true,
  ) {}

  /** Keeps nothing and finds nothing. */
  static disabled(): PersistedDays {
    return new PersistedDays(
      {
        read: () => Promise.resolve({ kind: "absent" }),
        write: () => Promise.resolve(false),
        names: () => Promise.resolve([]),
        delete: () => Promise.resolve(true),
      },
      "",
      () => undefined,
      DAY_HOLDS,
      false,
    );
  }

  /** The key of the days of `inputs.scheduled`. */
  keyOf(inputs: DayKeyInputs): DayKey {
    const ordered = inKeyOrder(inputs.scheduled);
    const cutoffs = [
      ...new Set(inputs.scheduled.map((s) => s.cut.cutoffMs)),
    ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return {
      format: DAY_FILE_VERSION,
      app: this.appBuild,
      holds: this.holds,
      server: inputs.account.server,
      user: inputs.account.user,
      libraries: [...inputs.libraries].sort(),
      stamp: inputs.stamp,
      catalog: inputs.catalog,
      utcOffsetMinutes: inputs.utcOffsetMinutes,
      inputs: inputs.inputs,
      curation: digestOf(ordered.map((s) => s.curation?.text ?? "").join(LINE)),
      cutoffs: cutoffs.map(String),
      channels: ordered.map((s) => s.channel.id.value),
      days: ordered.map((s) => s.n.toString()),
    };
  }

  /**
   * The days of `scheduled` from disk if the file's key is `key`, each made by `restore`, in the order of `scheduled`; null
   * otherwise, and `report` is told which. Never throws but for `StepsCancelled`. `options` paces the read.
   */
  async load(
    account: DayAccount,
    key: DayKey,
    scheduled: readonly Scheduled[],
    restore: (s: Scheduled, stored: StoredDay) => ChannelDay,
    options: StepOptions,
  ): Promise<ChannelDay[] | null> {
    if (!this.enabled) return null;
    const began = options.now();
    let stored: StoredText;
    try {
      stored = await this.store.read(account, nameOf(key));
    } catch {
      stored = { kind: "failed" };
    }
    if (stored.kind === "absent") return this.missed("Absent");
    if (stored.kind === "failed") return this.missed("Unreadable");
    let outcome: ChannelDay[] | DaySnapshotMiss;
    try {
      outcome = await runAsync(
        this.readSteps(stored.text, key, scheduled, restore),
        options,
      );
    } catch (e) {
      if (isCancelled(e)) throw e;
      outcome = "Unreadable";
    }
    if (typeof outcome === "string") return this.missed(outcome);
    this.report({
      kind: "Hit",
      chars: stored.text.length,
      ms: Math.round(options.now() - began),
    });
    return outcome;
  }

  private missed(reason: DaySnapshotMiss): null {
    this.report({ kind: "Miss", reason });
    return null;
  }

  private *readSteps(
    text: string,
    key: DayKey,
    scheduled: readonly Scheduled[],
    restore: (s: Scheduled, stored: StoredDay) => ChannelDay,
  ): Steps<ChannelDay[] | DaySnapshotMiss> {
    // The body is read only for a header that matches: a file for other inputs costs the checksum and one short line.
    const header = yield* readHeaderSteps(text);
    if (header.kind === "otherFormat") return "Format";
    const moved = firstDifference(header.key, key);
    if (moved !== null) return moved;
    const ordered = inKeyOrder(scheduled);
    const body = yield* readBodySteps(text, header, ordered.length);
    // Each day is the one its channel expects, by ID: a file whose days are in another order is a miss.
    if (!body.every((day, i) => day.channel === ordered[i].channel.id.value)) {
      return "Channels";
    }
    const byId = new Map<string, ChannelDay>();
    for (let i = 0; i < ordered.length; i++) {
      byId.set(
        ordered[i].channel.id.value,
        restore(ordered[i], body[i].stored),
      );
      yield "days-restore";
    }
    return scheduled.map((s) => byId.get(s.channel.id.value)!);
  }

  /**
   * Writes `days`, built under `key`, and deletes the account's files of older days. True when written. `options` paces the
   * encoding.
   */
  async save(
    account: DayAccount,
    key: DayKey,
    days: readonly ChannelDay[],
    options: StepOptions,
  ): Promise<boolean> {
    const name = nameOf(key);
    const failedKey = `${account.server}.${account.user}.${name}`;
    if (!this.enabled || this.failed.has(failedKey)) return false;
    const began = options.now();
    // The days in the key's own order, each found by its channel's ID: days that are not the key's channels are not written.
    const byId = new Map(days.map((d) => [d.channel.id.value, d]));
    const ordered = key.channels.map((id) => byId.get(id));
    let text: string | null = null;
    if (
      byId.size === days.length &&
      ordered.length === days.length &&
      ordered.every((d) => d !== undefined)
    ) {
      try {
        text = await runAsync(
          encodeDaysSteps(key, ordered as ChannelDay[]),
          options,
        );
      } catch (e) {
        if (isCancelled(e)) throw e;
      }
    }
    let written = false;
    if (text !== null && text.length <= MAX_DAY_CHARS) {
      try {
        written = await this.store.write(account, name, text);
      } catch {
        written = false;
      }
    }
    if (written && text !== null) {
      this.report({
        kind: "Saved",
        chars: text.length,
        ms: Math.round(options.now() - began),
      });
      try {
        await this.evict(account, key);
      } catch {
        // Only disk use: the next write tries again.
      }
    } else {
      this.failed.add(failedKey);
      this.report({ kind: "SaveFailed" });
    }
    return written;
  }

  // Keeps the KEEP latest sets (today's and the next day's), leaving out sets dated too far ahead of `saved` and names that
  // are not this cache's.
  private async evict(account: DayAccount, saved: DayKey): Promise<void> {
    const names = await this.store.names(account);
    const limit = BigInt(saved.cutoffs[saved.cutoffs.length - 1]) + FUTURE_MS;
    const sets = names.flatMap((name) => {
      const span = spanOf(name);
      return span !== null && span[0] <= limit ? [{ name, span }] : [];
    });
    sets.sort((a, b) =>
      a.span[1] !== b.span[1]
        ? a.span[1] < b.span[1]
          ? -1
          : 1
        : a.span[0] < b.span[0]
          ? -1
          : a.span[0] > b.span[0]
            ? 1
            : 0,
    );
    const kept = new Set(sets.slice(-KEEP).map((s) => s.name));
    for (const name of names) {
      if (!kept.has(name)) await this.store.delete(account, name);
    }
  }
}

function isCancelled(e: unknown): boolean {
  return e instanceof Error && e.name === "StepsCancelled";
}
