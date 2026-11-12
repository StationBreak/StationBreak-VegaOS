// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { valueEquals } from "../valueEquals";

describe("valueEquals", () => {
  it("comparesBigintsAndPrimitivesByValue", () => {
    expect(valueEquals(1n, 1n)).toBe(true);
    expect(valueEquals(1n, 2n)).toBe(false);
    expect(valueEquals(null, null)).toBe(true);
    expect(valueEquals(null, {})).toBe(false);
    expect(valueEquals(1, "1")).toBe(false);
  });

  it("comparesObjectsAndArraysStructurally", () => {
    expect(
      valueEquals({ a: [1n, { b: null }] }, { a: [1n, { b: null }] }),
    ).toBe(true);
    expect(valueEquals({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(valueEquals({ a: 1 }, { b: 1 })).toBe(false);
    expect(valueEquals([1, 2], [2, 1])).toBe(false);
    expect(valueEquals([], {})).toBe(false);
  });

  it("comparesMapsAndSetsWhateverTheirOrder", () => {
    expect(
      valueEquals(
        new Map([
          ["a", 1],
          ["b", 2],
        ]),
        new Map([
          ["b", 2],
          ["a", 1],
        ]),
      ),
    ).toBe(true);
    expect(valueEquals(new Map([["a", 1]]), new Map([["a", 2]]))).toBe(false);
    expect(valueEquals(new Map(), new Set())).toBe(false);
    expect(valueEquals(new Set([{ x: 1 }, 2]), new Set([2, { x: 1 }]))).toBe(
      true,
    );
    expect(valueEquals(new Set([1]), new Set([2]))).toBe(false);
  });
});
