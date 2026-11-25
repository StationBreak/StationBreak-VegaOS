import { DAY_START, FULL, MIN, dayOf } from "./liveFixtures";
import { nextDayNeeded } from "./guideDays";

// The guide's window is 6 hours from the half hour the clock is in. The next broadcast day is only worth building
// when that window runs past the end of today's day (every channel's day ends at the same boundary here).
const DAYS = [dayOf(1, FULL), dayOf(2, [[0, 24 * 60, "c", 0]])];
const DAY_END = DAY_START + 24 * 60 * MIN;

describe("nextDayNeeded", () => {
  it("is false while the whole window stays inside today's day", () => {
    expect(nextDayNeeded(DAYS, DAY_START + 10 * MIN)).toBe(false);
    expect(nextDayNeeded(DAYS, DAY_END - 6 * 60 * MIN)).toBe(false);
  });

  it("is true once the window runs past the end of the day", () => {
    expect(nextDayNeeded(DAYS, DAY_END - 5 * 60 * MIN)).toBe(true);
    expect(nextDayNeeded(DAYS, DAY_END - MIN)).toBe(true);
  });

  it("is false with no live channel day to follow", () => {
    expect(nextDayNeeded([], DAY_END - MIN)).toBe(false);
    expect(
      nextDayNeeded([dayOf(1, FULL, "NoNumber" as never)], DAY_END - MIN),
    ).toBe(false);
  });
});
