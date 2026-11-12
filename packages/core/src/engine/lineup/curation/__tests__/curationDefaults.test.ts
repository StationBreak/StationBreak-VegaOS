// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { CurationDefaults } from "../curationDefaults";

// Ported from CurationDefaultsTest.kt.
describe("CurationDefaults", () => {
  it("theShareCapIsAQuarterWithAnHourFloor", () => {
    expect(CurationDefaults.shareCapMs(0n)).toBe(3_600_000n);
    expect(CurationDefaults.shareCapMs(14_400_000n)).toBe(3_600_000n);
    expect(CurationDefaults.shareCapMs(100_000_000n)).toBe(25_000_000n);
  });
});
