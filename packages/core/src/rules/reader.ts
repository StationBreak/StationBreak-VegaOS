// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { InvalidRules, RulesDecoder } from "./decode";
import type { JsonNumber, JsonObject, JsonValue } from "./strictJson";
import {
  RulesJsonError,
  parseStrictJson,
  parseStrictJsonBytes,
} from "./strictJson";
import type { ChannelRules } from "./types";
import { FILLER_MODE_WIRE_NAME, fillerMode } from "./types";
import {
  RULES_LIMITS,
  RulesTypeError,
  hasUnpairedSurrogate as textHasUnpairedSurrogate,
} from "./vocabulary";

/**
 * The rules reader, translated from the Kotlin `RulesReader.kt` and `RulesResult.kt`. The file is untrusted: the
 * reader never throws for bad input, it returns `{ kind: "invalid" }` with a plain reason that holds no file content.
 *
 * The order is fixed: size and nesting limits, JSON, then `formatVersion` on its own (a newer file is
 * "update required" even if the rest of it is unreadable), then the body. Unknown fields are kept; an unknown kind
 * makes the file unsupported; a file that is malformed anywhere is invalid, whatever else it holds.
 */

/**
 * What `readRulesBytes` and `readRulesText` found in a rules file. Only `ok` may be scheduled.
 *
 * - `ok`: a file of version 1 to 3 that this reader read in full.
 * - `updateRequired`: the file is from a newer format. It is not read any further.
 * - `unsupported`: the file is well formed but uses a kind this app does not schedule. `rules` is set when the whole
 *   file could still be read (so it can be kept and written back) and null when part of it could not be understood.
 * - `invalid`: the file is not a valid rules file. `reason` is plain text with no file content in it.
 */
export type RulesResult =
  | { kind: "ok"; rules: ChannelRules }
  | { kind: "updateRequired"; version: bigint }
  | { kind: "unsupported"; reason: string; rules: ChannelRules | null }
  | { kind: "invalid"; reason: string };

const UNREADABLE = "The file could not be read";
const BAD_TEXT = "The file has a character that is not valid text";
const BELOW_ONE = "formatVersion must be 1 or more";
const NOT_WHOLE = "formatVersion must be a whole number of 1 or more";
const NOT_OBJECT = "The file is not a JSON object";

const WHOLE_NUMBER = /^-?(0|[1-9][0-9]*)$/;
const INT64_MIN = -9223372036854775808n;
const INT64_MAX = 9223372036854775807n;
const MAX_LONG_DIGITS = 19;

function invalid(reason: string): RulesResult {
  return { kind: "invalid", reason };
}

function isJsonNumber(value: JsonValue): value is JsonNumber {
  return (
    typeof value === "object" &&
    value !== null &&
    !(value instanceof Map) &&
    !Array.isArray(value) &&
    value.kind === "number"
  );
}

/** A `RulesJsonError` from the strict JSON reader is a bad file. Anything else is a bug in the reader, but a bug must
 * not crash the app over an untrusted file: it is a plain "could not be read", with nothing of the file in it. */
function failed(error: unknown): RulesResult {
  if (error instanceof RulesJsonError) return invalid(error.message);
  return invalid(UNREADABLE);
}

/**
 * Reads a file given as bytes: the size limit is checked before anything is decoded, and the bytes must be valid
 * UTF-8. Callers should hand over at most `RULES_LIMITS.MAX_BYTES` plus one byte (read that much and no more), so an
 * oversized or endless source is never held in memory.
 */
export function readRulesBytes(bytes: Uint8Array): RulesResult {
  if (bytes.length > RULES_LIMITS.MAX_BYTES) {
    return invalid(RULES_LIMITS.TOO_BIG);
  }
  let root: JsonValue;
  try {
    root = parseStrictJsonBytes(bytes);
  } catch (error) {
    return failed(error);
  }
  return readJsonSafely(root);
}

export function readRulesText(text: string): RulesResult {
  let root: JsonValue;
  try {
    root = parseStrictJson(text);
  } catch (error) {
    return failed(error);
  }
  return readJsonSafely(root);
}

/** `readJson`, with nothing allowed to escape: an untrusted file must never crash the caller. */
function readJsonSafely(root: JsonValue): RulesResult {
  try {
    return readJson(root);
  } catch (error) {
    return failed(error);
  }
}

function readJson(root: JsonValue): RulesResult {
  if (!(root instanceof Map)) return invalid(NOT_OBJECT);
  return readObject(root);
}

function readObject(root: JsonObject): RulesResult {
  const gate = versionGate(root);
  switch (gate.kind) {
    case "invalid":
      return invalid(gate.reason);
    case "newer":
      return { kind: "updateRequired", version: gate.version };
    case "current":
      return hasUnpairedSurrogate(root)
        ? invalid(BAD_TEXT)
        : decode(root, gate.version);
  }
}

type VersionGate =
  | { readonly kind: "current"; readonly version: number }
  | { readonly kind: "newer"; readonly version: bigint }
  | { readonly kind: "invalid"; readonly reason: string };

function versionGate(root: JsonObject): VersionGate {
  const element = root.get("formatVersion");
  const number =
    element !== undefined && isJsonNumber(element) ? element : null;
  const digits =
    number !== null && WHOLE_NUMBER.test(number.text) ? number.text : null;
  if (digits === null) return { kind: "invalid", reason: NOT_WHOLE };

  const negative = digits.startsWith("-");
  const magnitude = negative ? digits.slice(1) : digits;
  const value = magnitude.length > MAX_LONG_DIGITS ? null : BigInt(digits);
  // Too big for a Long: positive is certainly newer than this reader, negative is below 1.
  if (value === null || value < INT64_MIN || value > INT64_MAX) {
    return negative
      ? { kind: "invalid", reason: BELOW_ONE }
      : { kind: "newer", version: INT64_MAX };
  }
  if (value < 1n) return { kind: "invalid", reason: BELOW_ONE };
  if (value > BigInt(RULES_LIMITS.SUPPORTED_FORMAT_VERSION)) {
    return { kind: "newer", version: value };
  }
  return { kind: "current", version: Number(value) };
}

function decode(root: JsonObject, version: number): RulesResult {
  const decoder = new RulesDecoder(version);
  let rules: ChannelRules;
  try {
    rules = decoder.rules(root);
  } catch (error) {
    if (error instanceof InvalidRules) return invalid(error.reason);
    if (error instanceof RulesTypeError) {
      // The types check themselves too. A file whose unknown kinds were skipped can fail that check (no sources
      // left): it is then unsupported, not invalid.
      const unsupported = decoder.unsupported.reason;
      return unsupported !== null
        ? { kind: "unsupported", reason: unsupported, rules: null }
        : invalid(error.message);
    }
    return invalid(UNREADABLE);
  }
  const unsupported = decoder.unsupported.reason;
  if (unsupported !== null) {
    return { kind: "unsupported", reason: unsupported, rules: null };
  }
  const mode = fillerMode(rules);
  if (mode !== "none") {
    return {
      kind: "unsupported",
      reason: `filler mode '${FILLER_MODE_WIRE_NAME[mode]}' is not scheduled here`,
      rules,
    };
  }
  return { kind: "ok", rules };
}

function badText(text: string): boolean {
  return textHasUnpairedSurrogate(text);
}

function hasUnpairedSurrogate(element: JsonValue): boolean {
  if (typeof element === "string") return badText(element);
  if (typeof element === "boolean" || element === null) return false;
  if (Array.isArray(element)) return element.some(hasUnpairedSurrogate);
  if (element instanceof Map) {
    for (const [key, value] of element) {
      if (badText(key) || hasUnpairedSurrogate(value)) return true;
    }
    return false;
  }
  return false;
}
