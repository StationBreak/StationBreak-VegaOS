export type JsonNumber = { kind: "number"; text: string };
export type JsonObject = Map<string, JsonValue>;
export type JsonValue = null | boolean | string | JsonNumber | JsonValue[] | JsonObject;

export class RulesJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RulesJsonError";
  }
}

export const MAX_BYTES = 256 * 1024;
export const MAX_DEPTH = 16;

function isDigit(c: number): boolean {
  return c >= 0x30 && c <= 0x39;
}

function isHexDigit(c: number): boolean {
  return (
    (c >= 0x30 && c <= 0x39) ||
    (c >= 0x41 && c <= 0x46) ||
    (c >= 0x61 && c <= 0x66)
  );
}

function hexValue(c: number): number {
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x37;
  return c - 0x57;
}

function isWhitespace(c: number): boolean {
  return c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
}

function isLetter(c: number): boolean {
  return (
    (c >= 0x41 && c <= 0x5a) ||
    (c >= 0x61 && c <= 0x7a)
  );
}

export function parseStrictJsonBytes(bytes: Uint8Array): JsonValue {
  if (bytes.length > MAX_BYTES) {
    throw new RulesJsonError("File exceeds 256 KiB limit");
  }

  // Reject UTF-8 BOM
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    throw new RulesJsonError("File contains a UTF-8 byte-order mark");
  }

  let text: string;
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    text = decoder.decode(bytes);
  } catch {
    throw new RulesJsonError("Invalid UTF-8 encoding");
  }

  return parseStrictJson(text);
}

export function parseStrictJson(text: string): JsonValue {
  if (text.length === 0) {
    throw new RulesJsonError("Empty input");
  }

  // Reject text starting with U+FEFF
  if (text.charCodeAt(0) === 0xfeff) {
    throw new RulesJsonError("Text starts with U+FEFF");
  }

  const ctx: ParserContext = {
    text,
    pos: 0,
    seenNames: new Set<string>(),
    depth: 0,
  };

  const value = parseValue(ctx);

  // After the single top-level value only whitespace may follow
  skipWhitespace(ctx);
  if (ctx.pos !== text.length) {
    throw new RulesJsonError("Unexpected characters after value");
  }

  return value;
}

interface ParserContext {
  text: string;
  pos: number;
  seenNames: Set<string>;
  depth: number;
}

function parseValue(ctx: ParserContext): JsonValue {
  if (ctx.depth > MAX_DEPTH) {
    throw new RulesJsonError("Nesting depth exceeds limit");
  }

  skipWhitespace(ctx);

  if (ctx.pos >= ctx.text.length) {
    throw new RulesJsonError("Unexpected end of input");
  }

  const c = ctx.text.charCodeAt(ctx.pos);

  if (c === 0x7b) {
    // {
    return parseObject(ctx);
  } else if (c === 0x5b) {
    // [
    return parseArray(ctx);
  } else if (c === 0x22) {
    // "
    return parseString(ctx);
  } else if (c === 0x2d || isDigit(c)) {
    // - or digit
    return parseNumber(ctx);
  } else if (ctx.text.startsWith("true", ctx.pos)) {
    ctx.pos += 4;
    return true;
  } else if (ctx.text.startsWith("false", ctx.pos)) {
    ctx.pos += 5;
    return false;
  } else if (ctx.text.startsWith("null", ctx.pos)) {
    ctx.pos += 4;
    return null;
  } else {
    throw new RulesJsonError("Unexpected character");
  }
}

function parseObject(ctx: ParserContext): JsonObject {
  ctx.depth++;
  const obj = new Map<string, JsonValue>();
  ctx.pos++; // skip {

  skipWhitespace(ctx);

  if (ctx.pos < ctx.text.length && ctx.text.charCodeAt(ctx.pos) === 0x7d) {
    // }
    ctx.pos++;
    ctx.depth--;
    return obj;
  }

  while (true) {
    skipWhitespace(ctx);

    if (ctx.pos >= ctx.text.length) {
      throw new RulesJsonError("Unexpected end of input in object");
    }

    if (ctx.text.charCodeAt(ctx.pos) !== 0x22) {
      throw new RulesJsonError("Object key must be a string");
    }

    const name = parseString(ctx) as string;
    const decodedName = decodeString(name);

    // Check for duplicate names
    if (ctx.seenNames.has(decodedName)) {
      throw new RulesJsonError("The file repeats a member name");
    }
    ctx.seenNames.add(decodedName);

    skipWhitespace(ctx);

    if (ctx.pos >= ctx.text.length || ctx.text.charCodeAt(ctx.pos) !== 0x3a) {
      throw new RulesJsonError("Expected ':' after object key");
    }
    ctx.pos++; // skip :

    const value = parseValue(ctx);
    obj.set(decodedName, value);

    skipWhitespace(ctx);

    if (ctx.pos >= ctx.text.length) {
      throw new RulesJsonError("Unexpected end of input in object");
    }

    const c = ctx.text.charCodeAt(ctx.pos);
    if (c === 0x7d) {
      // }
      ctx.pos++;
      ctx.depth--;
      return obj;
    } else if (c !== 0x2c) {
      throw new RulesJsonError("Expected ',' or '}' in object");
    }
    ctx.pos++; // skip ,
  }
}

function parseArray(ctx: ParserContext): JsonValue[] {
  ctx.depth++;
  const arr: JsonValue[] = [];
  ctx.pos++; // skip [

  skipWhitespace(ctx);

  if (ctx.pos < ctx.text.length && ctx.text.charCodeAt(ctx.pos) === 0x5d) {
    // ]
    ctx.pos++;
    ctx.depth--;
    return arr;
  }

  while (true) {
    const value = parseValue(ctx);
    arr.push(value);

    skipWhitespace(ctx);

    if (ctx.pos >= ctx.text.length) {
      throw new RulesJsonError("Unexpected end of input in array");
    }

    const c = ctx.text.charCodeAt(ctx.pos);
    if (c === 0x5d) {
      // ]
      ctx.pos++;
      ctx.depth--;
      return arr;
    } else if (c !== 0x2c) {
      throw new RulesJsonError("Expected ',' or ']' in array");
    }
    ctx.pos++; // skip ,
  }
}

function parseNumber(ctx: ParserContext): JsonNumber {
  const start = ctx.pos;

  // Optional minus
  if (ctx.text.charCodeAt(ctx.pos) === 0x2d) {
    ctx.pos++;
  }

  // Integer part
  if (ctx.pos >= ctx.text.length) {
    throw new RulesJsonError("Unexpected end of input in number");
  }

  const c0 = ctx.text.charCodeAt(ctx.pos);
  if (c0 === 0x30) {
    // 0
    ctx.pos++;
  } else if (c0 >= 0x31 && c0 <= 0x39) {
    // 1-9
    while (
      ctx.pos < ctx.text.length &&
      isDigit(ctx.text.charCodeAt(ctx.pos))
    ) {
      ctx.pos++;
    }
  } else {
    throw new RulesJsonError("Invalid number");
  }

  let hasFraction = false;
  let hasExponent = false;

  // Optional fraction
  if (ctx.pos < ctx.text.length && ctx.text.charCodeAt(ctx.pos) === 0x2e) {
    hasFraction = true;
    ctx.pos++;

    if (ctx.pos >= ctx.text.length || !isDigit(ctx.text.charCodeAt(ctx.pos))) {
      throw new RulesJsonError("Invalid number: fraction must have digits");
    }

    while (
      ctx.pos < ctx.text.length &&
      isDigit(ctx.text.charCodeAt(ctx.pos))
    ) {
      ctx.pos++;
    }
  }

  // Optional exponent
  if (
    ctx.pos < ctx.text.length &&
    (ctx.text.charCodeAt(ctx.pos) === 0x65 || ctx.text.charCodeAt(ctx.pos) === 0x45)
  ) {
    hasExponent = true;
    ctx.pos++;

    if (
      ctx.pos < ctx.text.length &&
      (ctx.text.charCodeAt(ctx.pos) === 0x2b || ctx.text.charCodeAt(ctx.pos) === 0x2d)
    ) {
      ctx.pos++;
    }

    if (ctx.pos >= ctx.text.length || !isDigit(ctx.text.charCodeAt(ctx.pos))) {
      throw new RulesJsonError("Invalid number: exponent must have digits");
    }

    while (
      ctx.pos < ctx.text.length &&
      isDigit(ctx.text.charCodeAt(ctx.pos))
    ) {
      ctx.pos++;
    }
  }

  const text = ctx.text.substring(start, ctx.pos);
  return { kind: "number", text };
}

function parseString(ctx: ParserContext): string {
  ctx.pos++; // skip "
  let result = "";

  while (ctx.pos < ctx.text.length) {
    const c = ctx.text.charCodeAt(ctx.pos);

    if (c === 0x22) {
      ctx.pos++;
      return result;
    }

    if (c === 0x5c) {
      // Escape
      ctx.pos++;
      if (ctx.pos >= ctx.text.length) {
        throw new RulesJsonError("Unexpected end of input in escape");
      }

      const esc = ctx.text.charCodeAt(ctx.pos);
      switch (esc) {
        case 0x22: // "
          result += '"';
          ctx.pos++;
          break;
        case 0x5c: // \\
          result += "\\";
          ctx.pos++;
          break;
        case 0x2f: // /
          result += "/";
          ctx.pos++;
          break;
        case 0x62: // \b
          result += "\b";
          ctx.pos++;
          break;
        case 0x66: // \f
          result += "\f";
          ctx.pos++;
          break;
        case 0x6e: // \n
          result += "\n";
          ctx.pos++;
          break;
        case 0x72: // \r
          result += "\r";
          ctx.pos++;
          break;
        case 0x74: // \t
          result += "\t";
          ctx.pos++;
          break;
        case 0x75: // \uXXXX
          ctx.pos++;
          if (ctx.pos + 4 > ctx.text.length) {
            throw new RulesJsonError("Invalid unicode escape: not enough hex digits");
          }
          const hex = ctx.text.substring(ctx.pos, ctx.pos + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            throw new RulesJsonError("Invalid unicode escape: expected 4 hex digits");
          }
          const codePoint = parseInt(hex, 16);
          ctx.pos += 4;

          // Check for surrogate pairs
          if (codePoint >= 0xd800 && codePoint <= 0xdbff) {
            // High surrogate: look for low surrogate
            if (
              ctx.pos + 6 <= ctx.text.length &&
              ctx.text.charCodeAt(ctx.pos) === 0x5c &&
              ctx.text.charCodeAt(ctx.pos + 1) === 0x75
            ) {
              ctx.pos += 2;
              const lowHex = ctx.text.substring(ctx.pos, ctx.pos + 4);
              if (!/^[0-9a-fA-F]{4}$/.test(lowHex)) {
                throw new RulesJsonError("Invalid unicode escape: expected 4 hex digits after high surrogate");
              }
              const lowCodePoint = parseInt(lowHex, 16);
              ctx.pos += 4;

              if (lowCodePoint >= 0xdc00 && lowCodePoint <= 0xdfff) {
                // Valid low surrogate
                const combined = 0x10000 + ((codePoint - 0xd800) << 10) + (lowCodePoint - 0xdc00);
                result += String.fromCodePoint(combined);
              } else {
                throw new RulesJsonError("Invalid unicode escape: low surrogate expected after high surrogate");
              }
            } else {
              throw new RulesJsonError("Invalid unicode escape: low surrogate expected after high surrogate");
            }
          } else if (codePoint >= 0xdc00 && codePoint <= 0xdfff) {
            // Low surrogate without high surrogate
            throw new RulesJsonError("Invalid unicode escape: low surrogate without high surrogate");
          } else {
            result += String.fromCodePoint(codePoint);
          }
          break;
        default:
          throw new RulesJsonError("Invalid escape sequence");
      }
    } else if (c < 0x20) {
      // Raw control character
      throw new RulesJsonError("String contains raw control character");
    } else {
      // Regular character
      result += ctx.text.charAt(ctx.pos);
      ctx.pos++;
    }
  }

  throw new RulesJsonError("Unterminated string");
}

function decodeString(encoded: string): string {
  // This function decodes a string as it would appear in JSON (for name comparison)
  let result = "";
  let i = 0;

  while (i < encoded.length) {
    const c = encoded.charCodeAt(i);

    if (c === 0x5c) {
      // Escape
      i++;
      if (i >= encoded.length) {
        throw new RulesJsonError("Unexpected end of input in escape");
      }

      const esc = encoded.charCodeAt(i);
      switch (esc) {
        case 0x22: // "
          result += '"';
          i++;
          break;
        case 0x5c: // \\
          result += "\\";
          i++;
          break;
        case 0x2f: // /
          result += "/";
          i++;
          break;
        case 0x62: // \b
          result += "\b";
          i++;
          break;
        case 0x66: // \f
          result += "\f";
          i++;
          break;
        case 0x6e: // \n
          result += "\n";
          i++;
          break;
        case 0x72: // \r
          result += "\r";
          i++;
          break;
        case 0x74: // \t
          result += "\t";
          i++;
          break;
        case 0x75: // \uXXXX
          i++;
          if (i + 4 > encoded.length) {
            throw new RulesJsonError("Invalid unicode escape: not enough hex digits");
          }
          const hex = encoded.substring(i, i + 4);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            throw new RulesJsonError("Invalid unicode escape: expected 4 hex digits");
          }
          const codePoint = parseInt(hex, 16);
          i += 4;

          // Check for surrogate pairs
          if (codePoint >= 0xd800 && codePoint <= 0xdbff) {
            // High surrogate: look for low surrogate
            if (
              i + 6 <= encoded.length &&
              encoded.charCodeAt(i) === 0x5c &&
              encoded.charCodeAt(i + 1) === 0x75
            ) {
              i += 2;
              const lowHex = encoded.substring(i, i + 4);
              if (!/^[0-9a-fA-F]{4}$/.test(lowHex)) {
                throw new RulesJsonError("Invalid unicode escape: expected 4 hex digits after high surrogate");
              }
              const lowCodePoint = parseInt(lowHex, 16);
              i += 4;

              if (lowCodePoint >= 0xdc00 && lowCodePoint <= 0xdfff) {
                // Valid low surrogate
                const combined = 0x10000 + ((codePoint - 0xd800) << 10) + (lowCodePoint - 0xdc00);
                result += String.fromCodePoint(combined);
              } else {
                throw new RulesJsonError("Invalid unicode escape: low surrogate expected after high surrogate");
              }
            } else {
              throw new RulesJsonError("Invalid unicode escape: low surrogate expected after high surrogate");
            }
          } else if (codePoint >= 0xdc00 && codePoint <= 0xdfff) {
            // Low surrogate without high surrogate
            throw new RulesJsonError("Invalid unicode escape: low surrogate without high surrogate");
          } else {
            result += String.fromCodePoint(codePoint);
          }
          break;
        default:
          throw new RulesJsonError("Invalid escape sequence");
      }
    } else {
      result += encoded.charAt(i);
      i++;
    }
  }

  return result;
}

function skipWhitespace(ctx: ParserContext): void {
  while (ctx.pos < ctx.text.length && isWhitespace(ctx.text.charCodeAt(ctx.pos))) {
    ctx.pos++;
  }
}

export function isWholeNumber(n: JsonNumber): boolean {
  const text = n.text;
  // Must match /^-?(0|[1-9][0-9]*)$/
  if (text.length === 0) {
    return false;
  }

  let start = 0;
  if (text[0] === "-") {
    start = 1;
  }

  if (start === text.length) {
    return false;
  }

  if (text[start] === "0") {
    // Must be exactly "0" or "-0"
    return start === text.length - 1 && text !== "-0";
  }

  if (text[start] < "1" || text[start] > "9") {
    return false;
  }

  for (let i = start + 1; i < text.length; i++) {
    if (!isDigit(text.charCodeAt(i))) {
      return false;
    }
  }

  return true;
}
