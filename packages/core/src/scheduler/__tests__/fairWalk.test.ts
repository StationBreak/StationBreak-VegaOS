// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { fairGapMs } from "../curatedWalk";

// Ported from CuratedFairWalkTest.kt: the saturation rule. The walk itself is checked by key-order-v7.json.

const HOUR = 3_600_000n;

it("aGroupThatNeedsMoreThanThreeQuartersOfThePassBetweenItsTurnsHasASmallerGap", () => {
  const length = 383n * HOUR;
  // 142 turns at 3 hours is 426 hours, above 0.75 * 383 = 287.25: saturated, gap 0.6 * 383 / 142 hours.
  expect(fairGapMs(142, length, 3n * HOUR)).toBe((3n * length) / (5n * 142n));
  expect(fairGapMs(142, length, 3n * HOUR)).toBeLessThan(3n * HOUR);
  // 60 turns at 3 hours is 180 hours: the gap is the tuning's.
  expect(fairGapMs(60, length, 3n * HOUR)).toBe(3n * HOUR);
});

it("theSaturationBoundaryIsStrictlyAboveThreeQuarters", () => {
  const gap = 3n * HOUR;
  // units * gap * 4 == 3 * length exactly: not above, so not saturated.
  const exact = (100n * gap * 4n) / 3n;
  expect(fairGapMs(100, exact, gap)).toBe(gap);
  expect(fairGapMs(100, exact - 1n, gap)).toBe((3n * (exact - 1n)) / 500n);
  expect(fairGapMs(100, exact + 1n, gap)).toBe(gap);
});
