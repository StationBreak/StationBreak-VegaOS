// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { KID_LEVEL, isKidLevel } from "../episodeRating";

// #216: one predicate says whether a rating level is a kid one; an item's and a series' kid rating both use it.

describe("episodeRating", () => {
  it("isKidLevelIsTrueForAllAndSevenOnly", () => {
    expect(KID_LEVEL).toBe(1);
    expect(isKidLevel(0)).toBe(true);
    expect(isKidLevel(1)).toBe(true);
    expect(isKidLevel(2)).toBe(false);
    expect(isKidLevel(7)).toBe(false);
  });

  it("anUnknownLevelIsNotAKidOne", () => {
    expect(isKidLevel(null)).toBe(false);
  });
});
