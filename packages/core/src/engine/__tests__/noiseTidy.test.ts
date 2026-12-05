// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { tidy } from "../noiseTidy";

// Ported from NoiseTidyTest.kt: the code points `tidy` reads as a space or a dash (#1088), and the ones just outside each
// range.
const range = (first: number, last: number): number[] =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i);

const SPACES = [0x09, 0x0a, 0x0d, 0xa0, 0x1680]
  .concat(range(0x2000, 0x200a))
  .concat([0x202f, 0x205f, 0x3000]);
const DASHES = range(0x2010, 0x2015).concat([0x2212, 0xfe58, 0xfe63, 0xff0d]);

// Each is next to a listed range: the ones before, between and after.
const OUTSIDE = [
  0x1fff, 0x200b, 0x200c, 0x2016, 0x2211, 0x2213, 0xfe57, 0xfe59, 0xfe62,
  0xfe64, 0xff0c, 0xff0e, 0xa1, 0x167f, 0x1681, 0x202e, 0x2030, 0x205e, 0x2060,
  0x2fff, 0x3001,
];

const around = (code: number): string => `a${String.fromCharCode(code)}b`;

describe("NoiseTidy", () => {
  it("everyListedSpaceBecomesASpaceAndEveryListedDashAHyphen", () => {
    for (const code of SPACES) expect(tidy(around(code))).toBe("a b");
    for (const code of DASHES) expect(tidy(around(code))).toBe("a-b");
  });

  it("aRatingTidyTakesTheDashesButNotTheSpacesOtherThanU0020", () => {
    for (const code of DASHES) expect(tidy(around(code), false)).toBe("a-b");
    for (const code of SPACES) {
      expect(tidy(around(code), false)).toBe(around(code));
    }
    expect(tidy("  a    b  ", false)).toBe("a b");
  });

  it("theCodePointsJustOutsideEachRangeAreUntouched", () => {
    for (const code of OUTSIDE) {
      expect(tidy(around(code))).toBe(around(code));
    }
  });

  it("aTextWithNoNoiseComesBackAsItIs", () => {
    expect(tidy("")).toBe("");
    expect(tidy("TV-14")).toBe("TV-14");
    expect(tidy("   ")).toBe("");
  });
});
