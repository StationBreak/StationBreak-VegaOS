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

export const MAX_BYTES = 256 * 1024;
export const MAX_DEPTH = 16;

const NUMBER = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
const WHOLE = /^-?(?:0|[1-9][0-9]*)$/;
const ESCAPES: Record<string, string> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
};

function fail(message: string): never {
  throw new RulesJsonError(message);
}

/** True when the number is written with digits only: no fraction, no exponent, and not "-0". */
export function isWholeNumber(n: JsonNumber): boolean {
  return WHOLE.test(n.text) && n.text !== "-0";
}

function checkSurrogates(s: string): void {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
      else fail("A string holds an unpaired surrogate");
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      fail("A string holds an unpaired surrogate");
    }
  }
}

export function parseStrictJson(text: string): JsonValue {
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
    let out = "";
    for (;;) {
      if (pos >= text.length) fail("A string is not closed");
      const c = text.charCodeAt(pos);
      if (c === 0x22) {
        pos++;
        break;
      }
      if (c < 0x20) fail("A string holds a control character");
      if (c !== 0x5c) {
        out += text[pos++];
        continue;
      }
      const e = text[pos + 1];
      if (e === "u") {
        const hex = text.slice(pos + 2, pos + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex))
          fail("A string has a bad \\u escape");
        out += String.fromCharCode(parseInt(hex, 16));
        pos += 6;
      } else if (e !== undefined && e in ESCAPES) {
        out += ESCAPES[e];
        pos += 2;
      } else {
        fail("A string has a bad escape");
      }
    }
    checkSurrogates(out);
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
    if (depth > MAX_DEPTH) fail("The file is nested too deeply");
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
    if (depth > MAX_DEPTH) fail("The file is nested too deeply");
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

  const value = readValue(0);
  skipWhitespace();
  if (pos < text.length) fail("The file is not valid JSON");
  return value;
}

export function parseStrictJsonBytes(bytes: Uint8Array): JsonValue {
  if (bytes.length > MAX_BYTES) fail("The file is over 256 KiB");
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    fail("The file starts with a byte-order mark");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return fail("The file is not valid UTF-8");
  }
  return parseStrictJson(text);
}
