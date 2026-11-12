// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { assertTrue } from "../../../../testing/curationFixtures";
import { log2Q16, specificityQ16 } from "../fitScore";

// Ported from FixedPointTest.kt.
describe("FixedPoint", () => {
  it("log2OfPowersOfTwoIsExact", () => {
    expect(log2Q16(2n)).toBe(65_536n);
    expect(log2Q16(4n)).toBe(131_072n);
    expect(log2Q16(8n)).toBe(196_608n);
    expect(log2Q16(1024n)).toBe(655_360n);
  });

  it("log2IsMonotonic", () => {
    let previous = log2Q16(1n);
    for (let x = 2n; x <= 5_000n; x++) {
      const now = log2Q16(x);
      assertTrue(now >= previous, `log2 fell at ${x}`);
      previous = now;
    }
  });

  it("specificityValues", () => {
    expect(specificityQ16(0)).toBe(6_553_600n);
    expect(specificityQ16(2)).toBe(3_276_800n);
    expect(specificityQ16(6)).toBe(2_184_533n);
  });

  it("badInputsAreRefused", () => {
    expect(() => log2Q16(0n)).toThrow(RangeError);
    expect(() => specificityQ16(-1)).toThrow(RangeError);
  });
});
