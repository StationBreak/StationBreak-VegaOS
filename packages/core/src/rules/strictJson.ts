// Strict JSON for rules files: RFC 8259 narrowed by I-JSON (RFC 7493). A platform JSON.parse
// silently accepts a repeated member name and rounds big numbers, so this reader is its own.
// Numbers keep their exact spelling; the caller asks isWholeNumber where a whole number is required.

export type JsonNumber = { kind: "number"; text: string };
export type JsonObject = Map<string, JsonValue>;
export type JsonValue =
  null | boolean | string | JsonNumber | JsonValue[] | JsonObject;

export class RulesJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RulesJsonError";
  }
}

import { RULES_LIMITS } from "./vocabulary";
import { decodeUtf8StrictSteps } from "../primitives/utf8";
import { runSync, type Steps } from "../engine/stepping";

export const MAX_BYTES: number = RULES_LIMITS.MAX_BYTES;
export const MAX_DEPTH: number = RULES_LIMITS.MAX_DEPTH;

/** The size and nesting limits of a read. A rules file keeps the defaults; the lineup file, which holds rules files, is bigger and deeper. */
export interface JsonLimits {
  readonly maxBytes: number;
  readonly maxDepth: number;
}

const RULES_JSON_LIMITS: JsonLimits = {
  maxBytes: MAX_BYTES,
  maxDepth: MAX_DEPTH,
};

/**
 * Characters read between two yields of `parseStrictJsonSteps`, checked at the end of each member of an object and each element
 * of an array that the steps cover (`STEP_DEPTH`). A count of characters, not of time, so where the yields fall is the same on
 * every run. A value below that depth, a string or a number is never cut: it is one step, bounded by the file's size limit.
 */
export const JSON_STEP_CHARS = 8_192;

/**
 * How many levels of objects and arrays `parseStrictJsonSteps` reads as steps: the lineup file's root, its channel list and
 * each channel. Below that the reader is the plain recursive one: a generator for every small object of a rules file made
 * reading rules about 40% slower, and a rules file is small (`MAX_BYTES`).
 */
const STEP_DEPTH = 3;

const NUMBER = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const WHOLE = /^-?(?:0|[1-9][0-9]*)$/;
const ESCAPES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    '"': '"',
    "\\": "\\",
    "/": "/",
    b: "\b",
    f: "\f",
    n: "\n",
    r: "\r",
    t: "\t",
  }),
);

function fail(message: string): never {
  throw new RulesJsonError(message);
}

/** True when the number is written with digits only: no fraction, no exponent, and not "-0". */
export function isWholeNumber(n: JsonNumber): boolean {
  return WHOLE.test(n.text) && n.text !== "-0";
}

/** Unicode noncharacters (U+FDD0 to U+FDEF, and U+xxFFFE and U+xxFFFF): RFC 7493 forbids them in strings. */
function isNoncharacter(codePoint: number): boolean {
  return (
    (codePoint >= 0xfdd0 && codePoint <= 0xfdef) ||
    (codePoint & 0xfffe) === 0xfffe
  );
}

/** Rejects an unpaired surrogate or a noncharacter in a decoded string or member name. */
function checkText(s: string): void {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        if (isNoncharacter(0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00))) {
          fail("A string holds a character that is not allowed");
        }
        i++;
      } else fail("A string holds an unpaired surrogate");
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      fail("A string holds an unpaired surrogate");
    } else if (isNoncharacter(c)) {
      fail("A string holds a character that is not allowed");
    }
  }
}

/** The length of `text` in UTF-8 bytes. A lone surrogate counts as three, the bytes of the replacement character. */
function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (
      c >= 0xd800 &&
      c <= 0xdbff &&
      i + 1 < text.length &&
      text.charCodeAt(i + 1) >= 0xdc00 &&
      text.charCodeAt(i + 1) <= 0xdfff
    ) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

export function parseStrictJson(
  text: string,
  limits: JsonLimits = RULES_JSON_LIMITS,
): JsonValue {
  return readerOf(text, limits).readAll();
}

/**
 * `parseStrictJson` as steps (see `engine/stepping.ts`): the one reader, yielding the label "json" about every
 * `JSON_STEP_CHARS` characters between the members of the top `STEP_DEPTH` levels, so a caller on a thread that must stay
 * responsive can pause inside a big file. Driven to the end it returns exactly what `parseStrictJson` does, and throws what
 * it throws (while the steps run).
 */
export function* parseStrictJsonSteps(
  text: string,
  limits: JsonLimits = RULES_JSON_LIMITS,
): Steps<JsonValue> {
  return yield* readerOf(text, limits).readAllSteps();
}

interface Reader {
  readAll(): JsonValue;
  readAllSteps(): Steps<JsonValue>;
}

function readerOf(text: string, limits: JsonLimits): Reader {
  const { maxBytes, maxDepth } = limits;
  // The limit is on bytes, as for the byte entry point: a UTF-16 unit is at least one byte and at most three, so a text
  // longer than the limit is over it, and one longer than a third of it is counted. Checked here so that no entry
  // point can skip the limit.
  if (text.length > maxBytes) fail("The file is over 256 KiB");
  if (text.length * 3 > maxBytes && utf8Length(text) > maxBytes) {
    fail("The file is over 256 KiB");
  }
  if (text.charCodeAt(0) === 0xfeff)
    fail("The file starts with a byte-order mark");
  let pos = 0;

  const skipWhitespace = () => {
    while (pos < text.length) {
      const c = text.charCodeAt(pos);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) pos++;
      else break;
    }
  };

  const readString = (): string => {
    pos++; // opening quote
    // Runs of plain characters are taken with one slice each and joined once: appending a character at a time is
    // quadratic on an engine that copies on every append.
    const parts: string[] = [];
    let runStart = pos;
    for (;;) {
      if (pos >= text.length) fail("A string is not closed");
      const c = text.charCodeAt(pos);
      if (c === 0x22) {
        if (pos > runStart) parts.push(text.slice(runStart, pos));
        pos++;
        break;
      }
      if (c < 0x20) fail("A string holds a control character");
      if (c !== 0x5c) {
        pos++;
        continue;
      }
      if (pos > runStart) parts.push(text.slice(runStart, pos));
      const e = text[pos + 1];
      if (e === "u") {
        const hex = text.slice(pos + 2, pos + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex))
          fail("A string has a bad \\u escape");
        parts.push(String.fromCharCode(parseInt(hex, 16)));
        pos += 6;
      } else if (e !== undefined && ESCAPES.has(e)) {
        parts.push(ESCAPES.get(e) as string);
        pos += 2;
      } else {
        fail("A string has a bad escape");
      }
      runStart = pos;
    }
    const out = parts.join("");
    checkText(out);
    return out;
  };

  const readNumber = (): JsonNumber => {
    NUMBER.lastIndex = pos;
    const m = NUMBER.exec(text);
    if (!m) fail("The file is not valid JSON");
    pos += m[0].length;
    return { kind: "number", text: m[0] };
  };

  const readValue = (depth: number): JsonValue => {
    skipWhitespace();
    const c = text[pos];
    if (c === "{") return readObject(depth + 1);
    if (c === "[") return readArray(depth + 1);
    if (c === '"') return readString();
    if (c === "-" || (c !== undefined && c >= "0" && c <= "9"))
      return readNumber();
    for (const word of ["true", "false", "null"]) {
      if (text.startsWith(word, pos)) {
        pos += word.length;
        return word === "null" ? null : word === "true";
      }
    }
    return fail("The file is not valid JSON");
  };

  const readObject = (depth: number): JsonObject => {
    if (depth > maxDepth) fail("The file is nested too deeply");
    pos++; // {
    const members: JsonObject = new Map();
    skipWhitespace();
    if (text[pos] === "}") {
      pos++;
      return members;
    }
    for (;;) {
      skipWhitespace();
      if (text[pos] !== '"') fail("The file is not valid JSON");
      const name = readString();
      if (members.has(name)) fail("The file repeats a member name");
      skipWhitespace();
      if (text[pos] !== ":") fail("The file is not valid JSON");
      pos++;
      members.set(name, readValue(depth));
      skipWhitespace();
      if (text[pos] === ",") pos++;
      else if (text[pos] === "}") {
        pos++;
        return members;
      } else fail("The file is not valid JSON");
    }
  };

  const readArray = (depth: number): JsonValue[] => {
    if (depth > maxDepth) fail("The file is nested too deeply");
    pos++; // [
    const items: JsonValue[] = [];
    skipWhitespace();
    if (text[pos] === "]") {
      pos++;
      return items;
    }
    for (;;) {
      items.push(readValue(depth));
      skipWhitespace();
      if (text[pos] === ",") pos++;
      else if (text[pos] === "]") {
        pos++;
        return items;
      } else fail("The file is not valid JSON");
    }
  };

  // The same two loops as `readObject` and `readArray`, as steps, for the top `STEP_DEPTH` levels; each member is read by
  // `readMember`, which is these again (a container within the depth) or `readValue` (anything else).
  let yieldedAt = 0;
  const due = (): boolean => {
    if (pos - yieldedAt < JSON_STEP_CHARS) return false;
    yieldedAt = pos;
    return true;
  };

  function* readMember(depth: number): Steps<JsonValue> {
    skipWhitespace();
    const c = text[pos];
    if (depth < STEP_DEPTH && c === "{")
      return yield* readObjectSteps(depth + 1);
    if (depth < STEP_DEPTH && c === "[")
      return yield* readArraySteps(depth + 1);
    return readValue(depth);
  }

  function* readObjectSteps(depth: number): Steps<JsonObject> {
    if (depth > maxDepth) fail("The file is nested too deeply");
    pos++; // {
    const members: JsonObject = new Map();
    skipWhitespace();
    if (text[pos] === "}") {
      pos++;
      return members;
    }
    for (;;) {
      skipWhitespace();
      if (text[pos] !== '"') fail("The file is not valid JSON");
      const name = readString();
      if (members.has(name)) fail("The file repeats a member name");
      skipWhitespace();
      if (text[pos] !== ":") fail("The file is not valid JSON");
      pos++;
      members.set(name, yield* readMember(depth));
      skipWhitespace();
      if (text[pos] === ",") pos++;
      else if (text[pos] === "}") {
        pos++;
        return members;
      } else fail("The file is not valid JSON");
      if (due()) yield "json";
    }
  }

  function* readArraySteps(depth: number): Steps<JsonValue[]> {
    if (depth > maxDepth) fail("The file is nested too deeply");
    pos++; // [
    const items: JsonValue[] = [];
    skipWhitespace();
    if (text[pos] === "]") {
      pos++;
      return items;
    }
    for (;;) {
      items.push(yield* readMember(depth));
      skipWhitespace();
      if (text[pos] === ",") pos++;
      else if (text[pos] === "]") {
        pos++;
        return items;
      } else fail("The file is not valid JSON");
      if (due()) yield "json";
    }
  }

  const finish = (value: JsonValue): JsonValue => {
    skipWhitespace();
    if (pos < text.length) fail("The file is not valid JSON");
    return value;
  };

  return {
    readAll: () => finish(readValue(0)),
    readAllSteps: function* () {
      return finish(yield* readMember(0));
    },
  };
}

export function parseStrictJsonBytes(
  bytes: Uint8Array,
  limits: JsonLimits = RULES_JSON_LIMITS,
): JsonValue {
  return runSync(parseStrictJsonBytesSteps(bytes, limits));
}

/** `parseStrictJsonBytes` as steps: the bytes are decoded ("utf8") and read ("json") a slice at a time. */
export function* parseStrictJsonBytesSteps(
  bytes: Uint8Array,
  limits: JsonLimits = RULES_JSON_LIMITS,
): Steps<JsonValue> {
  if (bytes.length > limits.maxBytes) fail("The file is over 256 KiB");
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    fail("The file starts with a byte-order mark");
  }
  // `decodeUtf8Strict` is our own validator, not `TextDecoder`'s `fatal` (which a runtime may ignore and turn invalid
  // bytes into U+FFFD, collapsing two different names into one).
  const text = yield* decodeUtf8StrictSteps(bytes);
  if (text === null) return fail("The file is not valid UTF-8");
  return yield* parseStrictJsonSteps(text, limits);
}
