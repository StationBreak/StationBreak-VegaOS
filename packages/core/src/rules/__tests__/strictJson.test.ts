import {
  parseStrictJson,
  parseStrictJsonBytes,
  isWholeNumber,
  RulesJsonError,
  MAX_BYTES,
  MAX_DEPTH,
} from "../strictJson";

describe("strict JSON parser", () => {
  test("accepts basic values", () => {
    expect(parseStrictJson("{}")).toEqual(new Map());
    expect(parseStrictJson("[]")).toEqual([]);
    expect(parseStrictJson("0")).toEqual({ kind: "number", text: "0" });
    expect(parseStrictJson("-1.25E-3")).toEqual({
      kind: "number",
      text: "-1.25E-3",
    });
    expect(parseStrictJson("123456789012345678901234567890")).toEqual({
      kind: "number",
      text: "123456789012345678901234567890",
    });
    expect(parseStrictJson("1e2")).toEqual({ kind: "number", text: "1e2" });
    expect(parseStrictJson("1.5")).toEqual({ kind: "number", text: "1.5" });

    const nested = parseStrictJson('{"a":{"b":1}}');
    expect(nested).toBeInstanceOf(Map);
    const outer = nested as Map<string, unknown>;
    const inner = outer.get("a") as Map<string, unknown>;
    expect(inner.get("b")).toEqual({ kind: "number", text: "1" });
  });

  test("rejects invalid numbers", () => {
    const invalidNumbers = [
      "01",
      "00",
      "+5",
      "1.",
      ".5",
      "0x1",
      "NaN",
      "Infinity",
      "-Infinity",
    ];

    const failures: string[] = [];
    invalidNumbers.forEach((input) => {
      try {
        parseStrictJson(input);
        failures.push(input);
      } catch (e) {
        if (!(e instanceof RulesJsonError)) {
          failures.push(input);
        }
      }
    });
    expect(failures).toEqual([]);
  });

  test("rejects empty input and malformed JSON", () => {
    const invalid = [
      "",
      "{",
      "[1,]",
      '{"a":1,}',
      "{'a':1}",
      "nul",
      "tru",
      '{"a":1}x',
    ];

    const failures: string[] = [];
    invalid.forEach((input) => {
      try {
        parseStrictJson(input);
        failures.push(input);
      } catch (e) {
        if (!(e instanceof RulesJsonError)) {
          failures.push(input);
        }
      }
    });
    expect(failures).toEqual([]);
  });

  test("rejects BOM and invalid UTF-8", () => {
    // BOM followed by "{}"
    const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d]);
    try {
      parseStrictJsonBytes(bomBytes);
      expect(true).toBe(false);
    } catch (e) {
      if (!(e instanceof RulesJsonError)) {
        throw e;
      }
      expect(e.message).toContain("byte-order mark");
    }

    // Invalid UTF-8 inside a string: 0xC3 0x28
    const invalidUtf8 = new Uint8Array([
      0x22, // "
      0xc3,
      0x28,
      0x22, // "
    ]);
    try {
      parseStrictJsonBytes(invalidUtf8);
      expect(true).toBe(false);
    } catch (e) {
      if (!(e instanceof RulesJsonError)) {
        throw e;
      }
    }

    // Encoded surrogate: 0xED 0xA0 0x80
    const surrogateBytes = new Uint8Array([
      0x22, // "
      0xed,
      0xa0,
      0x80,
      0x22, // "
    ]);
    try {
      parseStrictJsonBytes(surrogateBytes);
      expect(true).toBe(false);
    } catch (e) {
      if (!(e instanceof RulesJsonError)) {
        throw e;
      }
    }
  });

  test("rejects raw control characters in strings", () => {
    const tabString = '"\t"';
    try {
      parseStrictJson(tabString);
      expect(true).toBe(false);
    } catch (e) {
      if (!(e instanceof RulesJsonError)) {
        throw e;
      }
    }
  });

  test("rejects invalid escapes", () => {
    const invalidEscapes = ['"\\x"', '"\\u12"', '"\\ud800"', '"\\udc00"'];

    const failures: string[] = [];
    invalidEscapes.forEach((input) => {
      try {
        parseStrictJson(input);
        failures.push(input);
      } catch (e) {
        if (!(e instanceof RulesJsonError)) {
          failures.push(input);
        }
      }
    });
    expect(failures).toEqual([]);
  });

  test("accepts valid surrogate pair", () => {
    const result = parseStrictJson('"\\ud83d\\ude00"');
    expect(result).toBe("😀");
  });

  test("isWholeNumber", () => {
    expect(isWholeNumber({ kind: "number", text: "0" })).toBe(true);
    expect(isWholeNumber({ kind: "number", text: "-300" })).toBe(true);
    expect(isWholeNumber({ kind: "number", text: "42" })).toBe(true);
    expect(isWholeNumber({ kind: "number", text: "1.0" })).toBe(false);
    expect(isWholeNumber({ kind: "number", text: "1e2" })).toBe(false);
    expect(isWholeNumber({ kind: "number", text: "-0" })).toBe(false);
    expect(isWholeNumber({ kind: "number", text: "0.0" })).toBe(false);
    expect(isWholeNumber({ kind: "number", text: "1E2" })).toBe(false);
  });

  test("duplicate names are rejected", () => {
    const duplicates = [
      '{"a":1,"a":2}',
      '{"a":{"b":1,"b":2}}',
      '[{"a":1,"a":1}]',
      '{"note":1,"\\u006eote":2}',
      '{"a\\/b":1,"a/b":2}',
      '{"a\\\\":1,"a\\\\":2}',
    ];

    const failures: string[] = [];
    duplicates.forEach((input) => {
      try {
        parseStrictJson(input);
        failures.push(input);
      } catch (e) {
        if (!(e instanceof RulesJsonError)) {
          failures.push(input);
        }
      }
    });
    expect(failures).toEqual([]);
  });

  test("duplicate names in different objects are allowed", () => {
    const result = parseStrictJson(
      '{"a":{"x":1},"b":{"x":2},"c":[{"x":1},{"x":1}]}',
    );
    expect(result).toBeInstanceOf(Map);
  });

  test("escaped backslash and quote names are distinct", () => {
    const result = parseStrictJson('{"a\\\\":1,"a\\"":2,"a":3}');
    expect(result).toBeInstanceOf(Map);
    const obj = result as Map<string, unknown>;
    expect(obj.size).toBe(3);
  });

  test("depth limit", () => {
    // MAX_DEPTH nested arrays are accepted ("[]" is already one level)
    let arr16 = "[]";
    for (let i = 1; i < MAX_DEPTH; i++) {
      arr16 = "[" + arr16 + "]";
    }
    const result16 = parseStrictJson(arr16);
    expect(result16).toBeDefined();

    // One more level is rejected
    let arr17 = "[]";
    for (let i = 0; i < MAX_DEPTH; i++) {
      arr17 = "[" + arr17 + "]";
    }
    try {
      parseStrictJson(arr17);
      expect(true).toBe(false);
    } catch (e) {
      if (!(e instanceof RulesJsonError)) {
        throw e;
      }
    }
  });

  test("bytes size limit", () => {
    // MAX_BYTES + 1 bytes of 0xFF rejected with a message containing "256 KiB"
    const tooBig = new Uint8Array(MAX_BYTES + 1).fill(0xff);
    try {
      parseStrictJsonBytes(tooBig);
      expect(true).toBe(false);
    } catch (e) {
      if (!(e instanceof RulesJsonError)) {
        throw e;
      }
      expect(e.message).toContain("256 KiB");
    }

    // A file of exactly MAX_BYTES valid bytes is accepted (pad a string value with spaces)
    // {"s":"<spaces>"} sized to exactly MAX_BYTES
    const prefix = '{"s":"';
    const suffix = '"}';
    const spaceCount = MAX_BYTES - prefix.length - suffix.length;
    const spaces = " ".repeat(spaceCount);
    const json = prefix + spaces + suffix;
    const encoder = new TextEncoder();
    const bytes = encoder.encode(json);
    expect(bytes.length).toBe(MAX_BYTES);
    const result = parseStrictJsonBytes(bytes);
    expect(result).toBeInstanceOf(Map);
    const obj = result as Map<string, unknown>;
    expect(obj.get("s")).toBe(spaces);
  });

  test("__proto__ is kept as a normal key", () => {
    const result = parseStrictJson('{"__proto__":1}');
    expect(result).toBeInstanceOf(Map);
    const obj = result as Map<string, unknown>;
    expect(obj.has("__proto__")).toBe(true);
    expect(obj.get("__proto__")).toEqual({ kind: "number", text: "1" });
  });
});

// From the crew:security review of the rules reader.

describe("hardening", () => {
  test("a text over the size limit is refused by the text entry point too", () => {
    const failures: string[] = [];
    const big = `"${"a".repeat(MAX_BYTES)}"`;
    try {
      parseStrictJson(big);
      failures.push("accepted a text over the limit");
    } catch (e) {
      if (!(e instanceof RulesJsonError)) failures.push("wrong error");
    }
    expect(failures).toEqual([]);
  });

  test("noncharacters are refused, escaped or raw", () => {
    const bad = [
      '"\\uFFFF"',
      '"\\uFFFE"',
      '"\\uFDD0"',
      '"\\uFDEF"',
      '"\\ud83f\\udffe"',
      '"￿"',
      '"﷕"',
    ];
    const failures: string[] = [];
    for (const text of bad) {
      try {
        parseStrictJson(text);
        failures.push(text);
      } catch {
        // refused
      }
    }
    expect(failures).toEqual([]);
    expect(parseStrictJson('"\\ud83d\\ude00"')).toBe("😀");
  });

  describe("UTF-8 in bytes (the one validator is decodeUtf8Strict)", () => {
    // A JSON string around the bytes, so a valid sequence also parses.
    const quoted = (b: number[]) => new Uint8Array([0x22, ...b, 0x22]);
    const bad: [string, number[]][] = [
      ["overlong 2-byte", [0xc0, 0x80]],
      ["overlong 2-byte, upper edge", [0xc1, 0xbf]],
      ["overlong 3-byte", [0xe0, 0x80, 0x80]],
      ["overlong 4-byte", [0xf0, 0x80, 0x80, 0x80]],
      ["lone surrogate (U+D800)", [0xed, 0xa0, 0x80]],
      ["above U+10FFFF", [0xf4, 0x90, 0x80, 0x80]],
      ["lead byte F5", [0xf5, 0x80, 0x80, 0x80]],
      ["truncated 2-byte", [0xc3]],
      ["truncated 3-byte", [0xe2, 0x82]],
      ["stray continuation", [0x80]],
      ["invalid byte FF", [0xff]],
    ];
    const good: [string, number[], string][] = [
      ["ASCII", [0x41], "A"],
      ["2-byte", [0xc3, 0xa9], "\u00e9"],
      ["3-byte", [0xe2, 0x82, 0xac], "\u20ac"],
      ["4-byte", [0xf0, 0x9f, 0x98, 0x80], "\u{1F600}"],
      ["first 4-byte code point", [0xf0, 0x90, 0x80, 0x80], "\u{10000}"],
    ];

    // A runtime whose TextDecoder ignores `fatal` (or throws on it) must change nothing: the check is our own.
    const withTextDecoder = (decoder: unknown, run: () => void) => {
      const saved = Object.getOwnPropertyDescriptor(globalThis, "TextDecoder");
      Object.defineProperty(globalThis, "TextDecoder", {
        value: decoder,
        configurable: true,
        writable: true,
      });
      try {
        run();
      } finally {
        if (saved === undefined)
          Reflect.deleteProperty(globalThis, "TextDecoder");
        else Object.defineProperty(globalThis, "TextDecoder", saved);
      }
    };
    class IgnoresFatal {
      decode(bytes: Uint8Array): string {
        return Array.from(bytes, (b) => String.fromCharCode(b)).join("");
      }
    }
    class ThrowsOnFatal {
      constructor() {
        throw new TypeError("fatal is not supported");
      }
    }

    test.each(bad)("refuses %s", (_name, bytes) => {
      expect(() => parseStrictJsonBytes(quoted(bytes))).toThrow(
        "The file is not valid UTF-8",
      );
    });

    test.each(good)("still parses %s", (_name, bytes, text) => {
      expect(parseStrictJsonBytes(quoted(bytes))).toBe(text);
    });

    test.each([
      ["ignores fatal", IgnoresFatal],
      ["throws on fatal", ThrowsOnFatal],
    ])("with a TextDecoder that %s", (_name, decoder) => {
      withTextDecoder(decoder, () => {
        for (const [, bytes] of bad) {
          expect(() => parseStrictJsonBytes(quoted(bytes))).toThrow(
            "The file is not valid UTF-8",
          );
        }
        for (const [, bytes, text] of good) {
          expect(parseStrictJsonBytes(quoted(bytes))).toBe(text);
        }
      });
    });
  });

  test("a long string of escapes still parses in a sane time", () => {
    const started = Date.now();
    const text = `"${"\\n".repeat(100000)}"`;
    expect(parseStrictJson(text)).toBe("\n".repeat(100000));
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
