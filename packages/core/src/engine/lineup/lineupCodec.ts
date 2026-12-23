// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../model/channelId";
import { isBlank } from "../../model/ids";
import { LineupLimits } from "../../model/lineupLimits";
import { canonicalIdOrNull } from "../../model/types";
import { readRulesText } from "../../rules/reader";
import { STUDIO_FOLD_2_GATE } from "../../rules/studioFold2Gate";
import {
  parseStrictJson,
  parseStrictJsonBytesSteps,
  type JsonLimits,
  type JsonNumber,
  type JsonObject,
  type JsonValue,
} from "../../rules/strictJson";
import {
  checkBroadcastDay,
  upgradedToStudioFold2,
  type ChannelRules,
} from "../../rules/types";
import { writeRules } from "../../rules/writer";
import { runSync, type Steps } from "../stepping";
import {
  canHoldAddedMark,
  copyLineupChannel,
  createLineupChannel,
  customSource,
  leftoversSource,
  lineupOrNull,
  SHELF_REASONS,
  starterMapRules,
  starterSource,
  kindOf,
  type ChannelSource,
  type ChannelState,
  type CurationBasis,
  type Lineup,
  type LineupChannel,
  type ShelfReason,
  type ViewerChoice,
} from "./lineup";
import { LineupEdits } from "./lineupEdits";
import { type MovedNoticeEntry } from "./movedNotice";
import { givenUpMatters, refreshMeta, type RefreshMeta } from "./refreshMeta";

/**
 * The stored form of a `Lineup` (spec 12), ported from the Kotlin `LineupCodec.kt` and `MovedCodec.kt` at the reference
 * pin: compact JSON with `"version"` 3 to 8 (`VERSION` is the newest), byte for byte what the Fire app writes for the
 * same lineup. The file is written at the highest version any feature in it needs (`versionFor`): 3, 5 for a channel
 * with the viewer's added mark, 6 for a `noNumber` shelf reason, 7 for a meta `plannedWithoutCollections`, 8 for a
 * `moved` list. A version-1 or 2 file is read as it is (no viewer choices: `viewerChoicesKnown` is false and each
 * choice is inferred) and written back as 3. An unknown key or value, or a field of a later version in an older file,
 * makes the file `unreadable`; a file of a newer version is `newerVersion` and is never written over. One bad channel
 * `source` does not discard the rest: it is kept as an `unusable` source holding its JSON, written back unchanged.
 * The `moved` list is advice and is read leniently.
 *
 * Not ported (no Vega counterpart at this step): the version-4 `repairs` record (`TodayRepairs`, `RepairsCodec`). A
 * `repairs` key in a file below version 4 still makes it unreadable; in a file of version 4 or more its content is
 * ignored, as the Fire app ignores a record it cannot read, and a lineup saved here is never version 4 for it.
 *
 * Differences that only a hostile or hand-edited file shows, all through the one strict JSON reader (CONVENTIONS): a
 * repeated member name, a noncharacter or an unpaired surrogate anywhere in the file, or nesting past `MAX_DEPTH` makes
 * the whole file unreadable, where the Fire app's lenient parser loads it (and, past 32 levels in a `source`, keeps
 * the channel as unusable).
 *
 * Decoding never throws.
 */

/** The version written when nothing needs more: the lowest that holds the content. */
export const BASE_VERSION = 3;
/** The version that holds the top-level `repairs` object (read, not written here). */
export const REPAIRS_VERSION = 4;
/** The version that holds the per-channel `addedByViewer` mark. */
export const SWITCH_ONS_VERSION = 5;
/** The version that holds the `noNumber` shelf reason. */
export const NO_NUMBER_VERSION = 6;
/** The version that holds the meta field `plannedWithoutCollections`. */
export const GAVE_UP_VERSION = 7;
/** The version that holds the top-level `moved` list (#1097). */
export const MOVED_VERSION = 8;
/** The newest schema version this app reads and writes. */
export const VERSION = MOVED_VERSION;

/** What `decodeLineup` found. */
export type DecodedLineup =
  | {
      readonly kind: "loaded";
      readonly lineup: Lineup;
      readonly meta: RefreshMeta;
      /** 1 up to `VERSION`: a version below what the next save writes is an upgrade, so the caller keeps the old bytes. */
      readonly fileVersion: number;
      /** How many rules files the read upgraded to format 4 (ADR-0026): the file on disk still says 3 for them. */
      readonly upgradedRules: number;
    }
  | { readonly kind: "unreadable" }
  | { readonly kind: "newerVersion"; readonly version: number };

const UNREADABLE: DecodedLineup = { kind: "unreadable" };

// The file holds rules files as strings and is read strictly, so its depth and size are its own, wider than a rules
// file's. A source deeper than 32 levels is `unusable` (MAX_SOURCE_DEPTH); the root, the channel list and the channel
// take three levels more.
const FILE_LIMITS: JsonLimits = {
  maxBytes: LineupLimits.MAX_FILE_BYTES,
  maxDepth: 128,
};
const MAX_SOURCE_DEPTH = 32;

class Unreadable extends Error {}

function bad(message: string): never {
  throw new Unreadable(message);
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* Reading JSON values                                                                                               */
/* ---------------------------------------------------------------------------------------------------------------- */

const WHOLE = /^-?(0|[1-9][0-9]*)$/;
const INT_MIN = -2147483648n;
const INT_MAX = 2147483647n;
const LONG_MIN = -9223372036854775808n;
const LONG_MAX = 9223372036854775807n;

function isNumber(v: JsonValue | undefined): v is JsonNumber {
  return (
    typeof v === "object" &&
    v !== null &&
    !(v instanceof Map) &&
    !Array.isArray(v)
  );
}

function isObject(v: JsonValue | undefined): v is JsonObject {
  return v instanceof Map;
}

/** A whole JSON number in `min`..`max` (a string, a fraction or an exponent is none), else null. */
function wholeOrNull(
  v: JsonValue | undefined,
  min: bigint,
  max: bigint,
): bigint | null {
  if (!isNumber(v) || !WHOLE.test(v.text)) return null;
  const n = BigInt(v.text);
  return n >= min && n <= max ? n : null;
}

function longOrNull(v: JsonValue | undefined): bigint | null {
  return wholeOrNull(v, LONG_MIN, LONG_MAX);
}

function stringOrNull(v: JsonValue | undefined): string | null {
  return typeof v === "string" ? v : null;
}

// The typed fields of a strict `@Serializable` class: a wrong type, a missing required field or an unknown key throws.
class Fields {
  constructor(
    private readonly map: JsonObject,
    allowed: readonly string[],
  ) {
    for (const key of map.keys()) {
      if (!allowed.includes(key)) bad("An unknown key");
    }
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  raw(key: string): JsonValue | undefined {
    return this.map.get(key);
  }

  private required(key: string): JsonValue {
    const v = this.map.get(key);
    if (v === undefined) bad("A missing field");
    return v;
  }

  string(key: string): string {
    const v = this.required(key);
    if (typeof v !== "string") bad("A wrong type");
    return v;
  }

  boolean(key: string): boolean {
    const v = this.required(key);
    if (typeof v !== "boolean") bad("A wrong type");
    return v;
  }

  int(key: string): number {
    const n = wholeOrNull(this.required(key), INT_MIN, INT_MAX);
    if (n === null) bad("A wrong type");
    return Number(n);
  }

  long(key: string): bigint {
    const n = longOrNull(this.required(key));
    if (n === null) bad("A wrong type");
    return n;
  }

  // A `T? = null` field: absent and `null` are the same.
  optional<T>(key: string, read: (v: JsonValue) => T): T | null {
    const v = this.map.get(key);
    return v === undefined || v === null ? null : read(v);
  }

  // A `T?` field with no default: it must be there, and may be `null`.
  nullable<T>(key: string, read: (v: JsonValue) => T): T | null {
    const v = this.required(key);
    return v === null ? null : read(v);
  }
}

const asString = (v: JsonValue): string => {
  if (typeof v !== "string") bad("A wrong type");
  return v;
};
const asBoolean = (v: JsonValue): boolean => {
  if (typeof v !== "boolean") bad("A wrong type");
  return v;
};
const asInt = (v: JsonValue): number => {
  const n = wholeOrNull(v, INT_MIN, INT_MAX);
  if (n === null) bad("A wrong type");
  return Number(n);
};
const asLong = (v: JsonValue): bigint => {
  const n = longOrNull(v);
  if (n === null) bad("A wrong type");
  return n;
};
const asObject = (v: JsonValue): JsonObject => {
  if (!isObject(v)) bad("A wrong type");
  return v;
};
const asList = <T>(read: (v: JsonValue) => T) => {
  return (v: JsonValue): T[] => {
    if (!Array.isArray(v)) bad("A wrong type");
    return v.map(read);
  };
};

/* ---------------------------------------------------------------------------------------------------------------- */
/* Writing JSON values                                                                                               */
/* ---------------------------------------------------------------------------------------------------------------- */

function num(n: number | bigint): JsonNumber {
  return { kind: "number", text: String(n) };
}

function members(entries: readonly (readonly [string, JsonValue])[]) {
  return new Map<string, JsonValue>(entries);
}

/** `value` as compact JSON: no whitespace, members in order, a number as spelled (the Kotlin `Json` printer). */
function compact(value: JsonValue): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return `[${value.map(compact).join(",")}]`;
  if (value instanceof Map) {
    const parts: string[] = [];
    for (const [key, member] of value) {
      parts.push(`${JSON.stringify(key)}:${compact(member)}`);
    }
    return `{${parts.join(",")}}`;
  }
  return value.text;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* Sources                                                                                                           */
/* ---------------------------------------------------------------------------------------------------------------- */

const CUSTOM_KIND = "custom";
const PREVIOUS_RULES = "previousRules";
const RULES_FROM_MS = "rulesFromMs";
const SOURCE_KEYS: ReadonlyMap<string, readonly string[]> = new Map([
  [
    "starter",
    ["kind", "recipeKey", "edited", "rules", PREVIOUS_RULES, RULES_FROM_MS],
  ],
  ["leftovers", ["kind", "recipeKey", "maxRating"]],
  [CUSTOM_KIND, ["kind", "rules"]],
]);

function parseJson(text: string): JsonValue | undefined {
  try {
    return parseStrictJson(text, FILE_LIMITS);
  } catch {
    return undefined;
  }
}

// `edited` as the starter source reads it: a JSON boolean, else null.
function editedOf(rawJson: string): boolean | null {
  const root = parseJson(rawJson);
  const edited = isObject(root) ? root.get("edited") : undefined;
  return typeof edited === "boolean" ? edited : null;
}

/**
 * Whether a stored channel can carry the added mark: an unedited starter, or one this app cannot read whose JSON says it
 * is a starter that is not edited (it keeps its mark, so a newer app's rules do not cost it).
 */
function storedCanHoldAddedMark(source: ChannelSource): boolean {
  return (
    canHoldAddedMark(source) ||
    (source.kind === "unusable" &&
      kindOf(source.rawJson) === "starter" &&
      editedOf(source.rawJson) !== true)
  );
}

/** A channel's `source` as the file writes it, compact: what the days' key hashes (`dayInputs.ts`). */
export function channelSourceText(source: ChannelSource): string {
  return compact(sourceJson(source));
}

function sourceJson(source: ChannelSource): JsonValue {
  switch (source.kind) {
    case "starter": {
      const fields: [string, JsonValue][] = [
        ["kind", "starter"],
        ["recipeKey", source.recipeKey],
        ["edited", source.edited],
        ["rules", writeRules(source.rules)],
      ];
      if (source.previousRules !== null && source.rulesFromMs !== null) {
        fields.push([PREVIOUS_RULES, writeRules(source.previousRules)]);
        fields.push([RULES_FROM_MS, num(source.rulesFromMs)]);
      }
      return members(fields);
    }
    case "leftovers":
      return members([
        ["kind", "leftovers"],
        ["recipeKey", source.recipeKey],
        ["maxRating", source.maxRating],
      ]);
    case "custom":
      return members([
        ["kind", CUSTOM_KIND],
        ["rules", writeRules(source.rules)],
      ]);
    case "unusable":
      // Only decoding makes one, from JSON it parsed, so this gives back the very value it was made from.
      return parseJson(source.rawJson) ?? source.rawJson;
  }
}

// True when `value` has more than `levels` levels of objects and arrays.
function nestsDeeperThan(value: JsonValue, levels: number): boolean {
  if (value instanceof Map) {
    return (
      levels <= 0 ||
      [...value.values()].some((v) => nestsDeeperThan(v, levels - 1))
    );
  }
  if (Array.isArray(value)) {
    return levels <= 0 || value.some((v) => nestsDeeperThan(v, levels - 1));
  }
  return false;
}

function rulesOf(fields: JsonObject): ChannelRules | null {
  // Only rules this app can schedule; any other result keeps the channel unusable.
  const text = stringOrNull(fields.get("rules"));
  if (text === null) return null;
  const result = readRulesText(text);
  if (result.kind === "ok") return result.rules;
  const repaired = withUnsignedSeed(text);
  if (repaired === null) return null;
  const again = readRulesText(repaired);
  return again.kind === "ok" ? again.rules : null;
}

/**
 * `text` with a negative 64-bit seed rewritten as the same bits unsigned, or null when it has none. The app once
 * saved copies, new and reshuffled channels with a signed seed, which the rules reader refuses. The schedule is the same
 * either way (`epochSeed` takes the low 64 bits). Only stored lineups are repaired: rule files stay strict.
 */
function withUnsignedSeed(text: string): string | null {
  const root = parseJson(text);
  if (root === undefined || !isObject(root)) return null;
  const seed = root.get("seed");
  if (typeof seed !== "string" || !/^-[1-9][0-9]{0,18}$/.test(seed)) {
    return null;
  }
  const signed = BigInt(seed);
  if (signed !== BigInt.asIntN(64, signed)) return null;
  root.set("seed", BigInt.asUintN(64, signed).toString());
  return compact(root);
}

function starterOf(fields: JsonObject): ChannelSource | null {
  const key = stringOrNull(fields.get("recipeKey"));
  const edited = fields.get("edited");
  const rules = rulesOf(fields);
  if (key === null || typeof edited !== "boolean" || rules === null) {
    return null;
  }
  // The old rules and their boundary go together; old rules this app cannot read drop both.
  const previous = rulesOf(
    new Map([["rules", fields.get(PREVIOUS_RULES) ?? null]]),
  );
  const from = longOrNull(fields.get(RULES_FROM_MS));
  return previous !== null && from !== null
    ? starterSource({
        recipeKey: key,
        edited,
        rules,
        previousRules: previous,
        rulesFromMs: from,
      })
    : starterSource({ recipeKey: key, edited, rules });
}

function leftoversOf(fields: JsonObject): ChannelSource | null {
  const key = stringOrNull(fields.get("recipeKey"));
  if (key === null) return null;
  const ceiling = fields.get("maxRating");
  if (ceiling === null || typeof ceiling === "string") {
    return leftoversSource({ recipeKey: key, maxRating: ceiling });
  }
  return null;
}

function knownSource(kind: string, fields: JsonObject): ChannelSource | null {
  try {
    if (kind === "starter") return starterOf(fields);
    if (kind === "leftovers") return leftoversOf(fields);
    const rules = rulesOf(fields);
    return rules === null ? null : customSource(rules);
  } catch (error) {
    // A leftovers ceiling that is not on the ladder.
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/**
 * A channel's `source`. Unknown keys and an unknown `kind` throw (the file is unreadable); anything else wrong gives an
 * `unusable` source. Its output is also what the days' key hashes (`sourceJson`).
 */
function decodeSource(element: JsonValue): ChannelSource {
  const fields = isObject(element) ? element : null;
  const kind = fields === null ? null : stringOrNull(fields.get("kind"));
  if (fields !== null && kind !== null) {
    const allowed = SOURCE_KEYS.get(kind);
    if (allowed === undefined) bad("An unknown channel kind");
    for (const key of fields.keys()) {
      if (!allowed.includes(key)) bad("An unknown key in a channel source");
    }
  }
  if (nestsDeeperThan(element, MAX_SOURCE_DEPTH)) {
    return { kind: "unusable", rawJson: "null" };
  }
  const source =
    fields !== null && kind !== null ? knownSource(kind, fields) : null;
  return source ?? { kind: "unusable", rawJson: compact(element) };
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* Shelf reasons and states                                                                                          */
/* ---------------------------------------------------------------------------------------------------------------- */

const NO_NUMBER = "noNumber";
// The wire names of the shelf reasons: the names themselves. A new value is a new version.
const REASON_NAMES: readonly ShelfReason[] = SHELF_REASONS;
const STATES: readonly ChannelState[] = ["on", "shelf", "userHidden"];

// The reason `element` names. On a starter an unknown or mistyped one throws; anywhere else the field is ignored.
function reasonOf(element: JsonValue | undefined, starter: boolean) {
  if (!starter || element === undefined || element === null) return null;
  const found = REASON_NAMES.find((name) => name === element);
  if (found === undefined) bad("An unknown shelf reason");
  return found;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* Encoding                                                                                                          */
/* ---------------------------------------------------------------------------------------------------------------- */

function holds(channel: LineupChannel): boolean {
  return (
    channel.viewerChoice === "added" && storedCanHoldAddedMark(channel.source)
  );
}

function storesNoNumber(channel: LineupChannel): boolean {
  return (
    channel.shelfReason === "noNumber" && channel.source.kind === "starter"
  );
}

/** The version a file for `lineup` and `meta` is written as: the highest any feature in it needs. */
function versionFor(lineup: Lineup, meta: RefreshMeta): number {
  return Math.max(
    BASE_VERSION,
    lineup.channels.some(holds) ? SWITCH_ONS_VERSION : 0,
    lineup.channels.some(storesNoNumber) ? NO_NUMBER_VERSION : 0,
    givenUpMatters(meta, lineup) ? GAVE_UP_VERSION : 0,
    lineup.movedNotices.length > 0 ? MOVED_VERSION : 0,
  );
}

const orNull = <T>(v: T | null, make: (x: T) => JsonValue): JsonValue =>
  v === null ? null : make(v);

function channelJson(channel: LineupChannel): JsonValue {
  const fields: [string, JsonValue][] = [
    ["id", channel.id.value],
    ["defaultNumber", orNull(channel.defaultNumber, num)],
    ["numberOverride", orNull(channel.numberOverride, num)],
    ["nameOverride", channel.nameOverride],
    ["state", channel.state],
    ["onSinceMs", num(channel.onSinceMs)],
    ["source", sourceJson(channel.source)],
  ];
  if (channel.chosenByViewer) fields.push(["chosenByViewer", true]);
  if (holds(channel)) fields.push(["addedByViewer", true]);
  if (channel.leavesAtMs !== null && channel.source.kind !== "leftovers") {
    fields.push(["leavesAtMs", num(channel.leavesAtMs)]);
  }
  if (channel.shelfReason !== null && channel.source.kind === "starter") {
    fields.push(["shelfReason", channel.shelfReason]);
  }
  return members(fields);
}

// Null for an empty meta, so a file with nothing to say holds no `meta` key.
function metaJson(meta: RefreshMeta, lineup: Lineup): JsonValue | null {
  const gaveUp = givenUpMatters(meta, lineup);
  const fields: [string, JsonValue][] = [];
  const put = (key: string, v: bigint | null) => {
    if (v !== null) fields.push([key, num(v)]);
  };
  put("plannedGeneration", meta.plannedGeneration);
  put("collectionPassActedOn", meta.collectionPassActedOn);
  if (meta.plannedLibraries !== null) {
    fields.push(["plannedLibraries", [...meta.plannedLibraries]]);
  }
  put("extrasFromMs", meta.extrasFromMs);
  put("replanFromMs", meta.replanFromMs);
  // Written only while it matters: a file that never gave up, or no longer needs to, stays below 7.
  if (gaveUp) fields.push(["plannedWithoutCollections", true]);
  return fields.length === 0 ? null : members(fields);
}

// Written sorted by ID, and only IDs of channels of the lineup.
function basisJson(basis: CurationBasis, ids: ReadonlySet<string>): JsonValue {
  const on = [...basis.on]
    .map((id) => id.value)
    .filter((id) => ids.has(id))
    .sort();
  return members([
    ["fromMs", num(basis.fromMs)],
    ["on", on],
    ["household", basis.household],
  ]);
}

// The pending notices as the file holds them: an ID, two numbers and the epoch day, never a name or title.
function movedJson(notices: readonly MovedNoticeEntry[]): JsonValue {
  return notices.map((n) =>
    members([
      ["id", n.id.value],
      ["from", num(n.from)],
      ["to", num(n.to)],
      ["day", num(n.day)],
    ]),
  );
}

/**
 * The bytes to store for `lineup` and its `meta`: the lowest version that holds all of it. A mark on a channel that
 * cannot hold it is written as an ordinary choice.
 */
export function encodeLineup(
  lineup: Lineup,
  meta: RefreshMeta = refreshMeta(),
): Uint8Array {
  return runSync(encodeLineupSteps(lineup, meta));
}

/**
 * `encodeLineup` as steps (see `engine/stepping.ts`): the one algorithm, yielding after each channel ("lineup-encode"), so a
 * caller on a thread that must stay responsive can pause while a big lineup is written. Driven to the end it returns exactly
 * what `encodeLineup` does.
 */
export function* encodeLineupSteps(
  lineup: Lineup,
  meta: RefreshMeta = refreshMeta(),
): Steps<Uint8Array> {
  const ids = new Set(lineup.channels.map((c) => c.id.value));
  // Each channel is written out as compact text on its own, between two steps; `compact` writes a number as spelled, so a
  // piece of text carried as one goes into the file as it is, and the pieces are joined by the array as channels are.
  const written: JsonValue[] = [];
  for (const channel of lineup.channels) {
    written.push({ kind: "number", text: compact(channelJson(channel)) });
    yield "lineup-encode";
  }
  const fields: [string, JsonValue][] = [
    ["version", num(versionFor(lineup, meta))],
    ["serverId", lineup.serverId],
    ["userId", lineup.userId],
    ["catalogVersion", num(lineup.catalogVersion)],
    ["utcOffsetMinutes", num(lineup.utcOffsetMinutes)],
    ["finalised", lineup.finalised],
    ["channels", written],
  ];
  const metaValue = metaJson(meta, lineup);
  if (metaValue !== null) fields.push(["meta", metaValue]);
  if (!lineup.useMyCollections) fields.push(["useMyCollections", false]);
  if (!lineup.viewerChoicesKnown) fields.push(["viewerChoicesKnown", false]);
  if (lineup.curationBasis !== null) {
    fields.push(["curationBasis", basisJson(lineup.curationBasis, ids)]);
  }
  if (lineup.movedNotices.length > 0) {
    fields.push(["moved", movedJson(lineup.movedNotices)]);
  }
  return new TextEncoder().encode(compact(members(fields)));
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* Decoding                                                                                                          */
/* ---------------------------------------------------------------------------------------------------------------- */

const FILE_KEYS = [
  "version",
  "serverId",
  "userId",
  "catalogVersion",
  "utcOffsetMinutes",
  "finalised",
  "channels",
  "meta",
  "useMyCollections",
  "viewerChoicesKnown",
  "curationBasis",
  "repairs",
  "moved",
];
const CHANNEL_KEYS = [
  "id",
  "defaultNumber",
  "numberOverride",
  "nameOverride",
  "state",
  "onSinceMs",
  "source",
  "chosenByViewer",
  "addedByViewer",
  "leavesAtMs",
  "shelfReason",
];
const META_KEYS = [
  "plannedGeneration",
  "collectionPassActedOn",
  "plannedLibraries",
  "extrasFromMs",
  "replanFromMs",
  "plannedWithoutCollections",
];
const BASIS_KEYS = ["fromMs", "on", "household"];
const GAVE_UP_KEY = "plannedWithoutCollections";
const ADDED_KEY = "addedByViewer";

// The version as a whole number of 1 or more (a too-big one is newer than any app), or null.
function versionOf(root: JsonObject): number | null {
  const v = root.get("version");
  if (!isNumber(v) || !WHOLE.test(v.text)) return null;
  const n = BigInt(v.text);
  const value = n > INT_MAX ? Number(INT_MAX) : n < INT_MIN ? 0 : Number(n);
  return value >= 1 ? value : null;
}

// A JSON `true`, and nothing else: not `false`, `null`, a string or a number.
const isTrue = (v: JsonValue | undefined): boolean => v === true;

function validOffset(minutes: number): boolean {
  try {
    checkBroadcastDay({
      utcOffsetMinutes: minutes,
      start: null,
      extras: new Map(),
    });
    return true;
  } catch {
    return false;
  }
}

interface ChannelFile {
  readonly fields: Fields;
  readonly id: string;
  readonly defaultNumber: number | null;
  readonly numberOverride: number | null;
  readonly nameOverride: string | null;
  readonly state: ChannelState;
  readonly onSinceMs: bigint;
  readonly source: JsonValue;
  readonly chosenByViewer: boolean | null;
  readonly leavesAtMs: bigint | null;
}

function readChannel(value: JsonValue): ChannelFile {
  const fields = new Fields(asObject(value), CHANNEL_KEYS);
  const state = STATES.find((s) => s === fields.raw("state"));
  if (!fields.has("state") || state === undefined) bad("An unknown state");
  if (!fields.has("source")) bad("A missing field");
  return {
    fields,
    id: fields.string("id"),
    defaultNumber: fields.nullable("defaultNumber", asInt),
    numberOverride: fields.nullable("numberOverride", asInt),
    nameOverride: fields.nullable("nameOverride", asString),
    state,
    onSinceMs: fields.long("onSinceMs"),
    source: fields.raw("source") as JsonValue,
    chosenByViewer: fields.optional("chosenByViewer", asBoolean),
    leavesAtMs: fields.optional("leavesAtMs", asLong),
  };
}

// `added` is whether the file wrote the `addedByViewer` key (already checked to be `true`): it is kept on a channel
// that can hold it and needs the `chosenByViewer` that goes with it, and dropped quietly on one that cannot.
function channelOf(
  file: ChannelFile,
  inferChoice: boolean,
  added: boolean,
): LineupChannel {
  const source = decodeSource(file.source);
  const starter = source.kind === "starter";
  const touched = inferChoice
    ? file.state === "userHidden" ||
      file.numberOverride !== null ||
      file.nameOverride !== null
    : file.chosenByViewer === true;
  const held = added && storedCanHoldAddedMark(source);
  if (held && !touched) bad("An added channel is a chosen one");
  const viewerChoice: ViewerChoice = held
    ? "added"
    : touched
      ? "touched"
      : "none";
  return createLineupChannel({
    id: channelId(file.id),
    defaultNumber: file.defaultNumber,
    numberOverride: file.numberOverride,
    nameOverride: file.nameOverride,
    state: file.state,
    source,
    onSinceMs: file.onSinceMs,
    viewerChoice,
    // A starter or a custom channel (a retired starter) leaves; only a starter has a shelf reason.
    leavesAtMs: source.kind === "leftovers" ? null : file.leavesAtMs,
    shelfReason: reasonOf(file.fields.raw("shelfReason"), starter),
  });
}

// ADR-0026, the upgrade: once the gate has passed, rules that say 3 and hold a studio feature say 4 (a starter's
// previous rules too).
function upgraded(channel: LineupChannel, gatePassed: boolean): LineupChannel {
  if (!gatePassed) return channel;
  const upgrade = (rules: ChannelRules) => upgradedToStudioFold2(rules, true);
  const source = channel.source;
  if (source.kind === "starter") {
    return copyLineupChannel(channel, {
      source: starterMapRules(source, upgrade),
    });
  }
  if (source.kind === "custom") {
    return copyLineupChannel(channel, {
      source: customSource(upgrade(source.rules)),
    });
  }
  return channel;
}

// How many of `before`'s rules files `after` holds upgraded: the upgrade gives back the very rules it leaves alone.
function upgradesIn(before: LineupChannel, after: LineupChannel): number {
  const was = before.source;
  const now = after.source;
  if (was.kind === "starter" && now.kind === "starter") {
    return (
      (was.rules !== now.rules ? 1 : 0) +
      (was.previousRules !== now.previousRules ? 1 : 0)
    );
  }
  if (was.kind === "custom" && now.kind === "custom") {
    return was.rules !== now.rules ? 1 : 0;
  }
  return 0;
}

function readMeta(value: JsonValue | null | undefined): RefreshMeta {
  if (value === null || value === undefined) return refreshMeta();
  const fields = new Fields(asObject(value), META_KEYS);
  return refreshMeta({
    plannedGeneration: fields.optional("plannedGeneration", asLong),
    collectionPassActedOn: fields.optional("collectionPassActedOn", asLong),
    plannedLibraries: fields.optional("plannedLibraries", asList(asString)),
    extrasFromMs: fields.optional("extrasFromMs", asLong),
    replanFromMs: fields.optional("replanFromMs", asLong),
    plannedWithoutCollections: fields.optional(GAVE_UP_KEY, asBoolean) === true,
  });
}

// The basis, keeping only the IDs of channels of the lineup.
function readBasis(
  value: JsonValue,
  byValue: ReadonlyMap<string, ChannelId>,
): CurationBasis {
  const fields = new Fields(asObject(value), BASIS_KEYS);
  const known = new Set<ChannelId>();
  const on = fields.raw("on");
  if (on === undefined) bad("A missing field");
  for (const raw of asList(asString)(on)) {
    const id = isBlank(raw) ? undefined : byValue.get(raw);
    if (id !== undefined) known.add(id);
  }
  return {
    fromMs: fields.long("fromMs"),
    on: known,
    household: fields.boolean("household"),
  };
}

// The notices, read leniently: they are advice to the viewer, so an entry that does not read (a missing or mistyped
// key, a number out of range, a channel that is gone) is dropped, an extra key is ignored, and a list that is not a
// list is none. Nothing here can make the lineup unreadable.
function readMoved(
  element: JsonValue | undefined,
  byValue: ReadonlyMap<string, ChannelId>,
): MovedNoticeEntry[] {
  if (!Array.isArray(element)) return [];
  const range = (v: JsonValue | undefined) =>
    wholeOrNull(
      v,
      BigInt(LineupEdits.MIN_NUMBER),
      BigInt(LineupEdits.MAX_NUMBER),
    );
  const notices: MovedNoticeEntry[] = [];
  for (const entry of element) {
    if (!isObject(entry)) continue;
    const text = stringOrNull(entry.get("id"));
    const id = text === null || isBlank(text) ? undefined : byValue.get(text);
    const from = range(entry.get("from"));
    const to = range(entry.get("to"));
    const day = longOrNull(entry.get("day"));
    if (id !== undefined && from !== null && to !== null && day !== null) {
      notices.push({ id, from: Number(from), to: Number(to), day });
    }
  }
  return notices;
}

function* loadedOf(
  root: JsonObject,
  fileVersion: number,
  gatePassed: boolean,
): Steps<DecodedLineup> {
  const file = new Fields(root, FILE_KEYS);
  const serverText = file.string("serverId");
  const userText = file.string("userId");
  const catalogVersion = file.int("catalogVersion");
  const utcOffsetMinutes = file.int("utcOffsetMinutes");
  const finalised = file.boolean("finalised");
  const channelValues = file.raw("channels");
  if (channelValues === undefined) bad("A missing field");
  const channelFiles = asList(readChannel)(channelValues);
  const meta = readMeta(file.raw("meta"));
  const useMyCollections = file.optional("useMyCollections", asBoolean);
  const viewerChoicesKnown = file.optional("viewerChoicesKnown", asBoolean);
  const basisValue = file.raw("curationBasis");
  const hasRepairs = file.has("repairs");
  const moved = file.raw("moved");

  const server = canonicalIdOrNull(serverText);
  const user = canonicalIdOrNull(userText);
  if (server === null || user === null || !validOffset(utcOffsetMinutes)) {
    return UNREADABLE;
  }
  const inferred = fileVersion < 3;
  // Each channel's key as the file wrote it: undefined when absent (a `null` stays a value).
  const rawAdded = channelFiles.map((c) => c.fields.raw(ADDED_KEY));
  // A channel's source reads its rules again (a file inside the file): one step each, the file's biggest unit of work.
  const read: LineupChannel[] = [];
  for (const [i, c] of channelFiles.entries()) {
    read.push(channelOf(c, inferred, rawAdded[i] !== undefined));
    yield "lineup-channels";
  }
  const channels: LineupChannel[] = [];
  for (const c of read) {
    channels.push(upgraded(c, gatePassed));
    yield "lineup-upgrade";
  }
  const upgradedRules = read.reduce(
    (sum, c, i) => sum + upgradesIn(c, channels[i] as LineupChannel),
    0,
  );
  const byValue = new Map<string, ChannelId>(
    channels.map((c) => [c.id.value, c.id]),
  );
  const lineup = lineupOrNull({
    serverId: server,
    userId: user,
    catalogVersion,
    utcOffsetMinutes,
    finalised,
    channels,
    useMyCollections: useMyCollections ?? true,
    curationBasis:
      basisValue === undefined || basisValue === null
        ? null
        : readBasis(basisValue, byValue),
    viewerChoicesKnown: !inferred && viewerChoicesKnown !== false,
    movedNotices: readMoved(moved, byValue),
  });
  const stray = hasStrayField(
    channelFiles,
    {
      useMyCollections,
      viewerChoicesKnown,
      curationBasis: basisValue ?? null,
      moved: moved ?? null,
    },
    meta,
    fileVersion,
    hasRepairs,
    rawAdded,
  );
  if (lineup === null || stray) return UNREADABLE;
  return { kind: "loaded", lineup, meta, fileVersion, upgradedRules };
}

// Older versions are strict: a field of a later version in them was not written by this app.
function hasStrayField(
  channels: readonly ChannelFile[],
  top: {
    readonly useMyCollections: boolean | null;
    readonly viewerChoicesKnown: boolean | null;
    readonly curationBasis: JsonValue;
    readonly moved: JsonValue;
  },
  meta: RefreshMeta,
  fileVersion: number,
  hasRepairs: boolean,
  rawAdded: readonly (JsonValue | undefined)[],
): boolean {
  const stray = rawAdded.some(
    (raw) =>
      raw !== undefined && (fileVersion < SWITCH_ONS_VERSION || !isTrue(raw)),
  );
  const present = (v: JsonValue | undefined) => v !== undefined && v !== null;
  const version3Field =
    top.useMyCollections !== null ||
    top.viewerChoicesKnown !== null ||
    top.curationBasis !== null ||
    channels.some(
      (c) =>
        c.chosenByViewer !== null ||
        c.leavesAtMs !== null ||
        present(c.fields.raw("shelfReason")) ||
        (isObject(c.source) &&
          (c.source.has(PREVIOUS_RULES) || c.source.has(RULES_FROM_MS))),
    );
  return (
    stray ||
    (fileVersion < NO_NUMBER_VERSION &&
      channels.some((c) => c.fields.raw("shelfReason") === NO_NUMBER)) ||
    (fileVersion < 2 && meta.extrasFromMs !== null) ||
    (fileVersion < BASE_VERSION &&
      (version3Field || meta.replanFromMs !== null)) ||
    (fileVersion < REPAIRS_VERSION && hasRepairs) ||
    (fileVersion < MOVED_VERSION && top.moved !== null)
  );
}

// The meta key `plannedWithoutCollections` as the file wrote it (a `null` stays a value): stray below version 7, or when
// it is anything but `true`.
function strayGaveUp(root: JsonObject, fileVersion: number): boolean {
  const meta = root.get("meta");
  if (!isObject(meta) || !meta.has(GAVE_UP_KEY)) return false;
  return fileVersion < GAVE_UP_VERSION || !isTrue(meta.get(GAVE_UP_KEY));
}

/**
 * What `bytes` hold. Never throws: whatever else goes wrong is `unreadable`.
 *
 * Once the format 4 gate (`gatePassed`, `STUDIO_FOLD_2_GATE`) has passed, a channel's rules, and a starter's previous
 * rules, that say `formatVersion` 3 and hold a studio source, exclusion or filter come out saying 4 with nothing else
 * changed (ADR-0026), so the next save writes them as 4. Before it, the rules come out as they were written.
 */
export function decodeLineup(
  bytes: Uint8Array,
  gatePassed: boolean = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4,
): DecodedLineup {
  return runSync(decodeLineupSteps(bytes, gatePassed));
}

/**
 * `decodeLineup` as steps (see `engine/stepping.ts`): the one algorithm, yielding while the bytes are decoded ("utf8"),
 * while the JSON is read ("json") and after each channel ("lineup-channels", "lineup-upgrade"), so a caller on a thread
 * that must stay responsive can pause inside a file of up to a megabyte (#462: one call was 2.3 s on a Fire TV stick).
 * Driven to the end it returns exactly what `decodeLineup` does. A step is bounded by the data it reads: a slice of the
 * bytes, a slice of the text, or one channel (its rules text is read whole).
 */
export function* decodeLineupSteps(
  bytes: Uint8Array,
  gatePassed: boolean = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4,
): Steps<DecodedLineup> {
  try {
    // The bytes are checked as UTF-8 by the reader itself (a file that is not is `unreadable` all the same).
    const root = yield* parseStrictJsonBytesSteps(bytes, FILE_LIMITS);
    if (!isObject(root)) return UNREADABLE;
    const version = versionOf(root);
    if (version === null) return UNREADABLE;
    if (version > VERSION) return { kind: "newerVersion", version };
    if (strayGaveUp(root, version)) return UNREADABLE;
    return yield* loadedOf(root, version, gatePassed);
  } catch {
    return UNREADABLE;
  }
}
