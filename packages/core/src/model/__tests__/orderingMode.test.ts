// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  ORDERING_MODES,
  ORDERING_MODE_WIRE_NAME,
} from "../../rules/vocabulary";

// Ported from OrderingModeTest.kt. The ordering modes live in one module so the rules format and the scheduler share one
// type.

describe("OrderingMode", () => {
  it("wireNamesAreUniqueAndExact", () => {
    const names = ORDERING_MODES.map((it) => ORDERING_MODE_WIRE_NAME[it]);
    expect(names).toEqual([
      "shuffle",
      "chronological",
      "randomInOrder",
      "rotation",
      "inOrder",
      "curated",
    ]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("theEntriesKeepTheirDeclaredOrder", () => {
    expect([...ORDERING_MODES]).toEqual([
      "shuffle",
      "chronological",
      "randomInOrder",
      "rotation",
      "inOrder",
      "curated",
    ]);
  });
});
