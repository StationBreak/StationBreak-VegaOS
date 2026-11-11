// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { JsonObject, writeJson, type JsonValue } from "../jsonText";

describe("writeJson", () => {
  test("writes compact JSON in member order, with exact 64-bit integers", () => {
    const body = new JsonObject();
    body.member("b", 1);
    body.member("a", 2n ** 63n - 1n);
    body.member("c", [true, false, "x", []]);
    const inner = new JsonObject();
    inner.member("z", "y");
    body.member("d", inner);
    expect(writeJson(body)).toBe(
      '{"b":1,"a":9223372036854775807,"c":[true,false,"x",[]],"d":{"z":"y"}}',
    );
  });

  test("strings are escaped so they read back as written, including quotes, control characters and lone surrogates", () => {
    const odd = 'a"b\\c\nd\u0001e\ud800f ';
    const body = new JsonObject();
    body.member(odd, odd);
    const parsed = JSON.parse(writeJson(body)) as Record<string, string>;
    expect(Object.keys(parsed)).toEqual([odd]);
    expect(parsed[odd]).toBe(odd);
  });

  test("a number that is not a whole number is refused", () => {
    for (const bad of [Number.NaN, Infinity, -Infinity, 1.5, 2 ** 60]) {
      expect(() => writeJson(bad)).toThrow(RangeError);
    }
    expect(writeJson(-7)).toBe("-7");
    expect(writeJson(0)).toBe("0");
  });

  test("a value that is not JSON text is refused, never turned into an array", () => {
    for (const bad of [
      new Map([["a", 1]]),
      new Set([1]),
      { a: 1 },
      null,
      undefined,
    ]) {
      expect(() => writeJson(bad as unknown as JsonValue)).toThrow();
    }
  });

  test("a sparse array is refused, never written as [,]", () => {
    const sparse = new Array<JsonValue>(3);
    sparse[1] = "x";
    expect(() => writeJson(sparse)).toThrow();
  });
});
