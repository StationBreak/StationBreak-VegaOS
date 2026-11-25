import { DAY_START, FULL, MIN, dayOf } from "./liveFixtures";
import { dayEndMs } from "./guideDays";

// Where today's broadcast day ends: the latest end of any live channel's day. The guide asks for the next day only when its
// viewport reaches it.
const DAYS = [dayOf(1, FULL), dayOf(2, [[0, 24 * 60, "c", 0]])];

describe("dayEndMs", () => {
  it("is the end of the day the live channels hold", () => {
    expect(dayEndMs(DAYS)).toBe(DAY_START + 24 * 60 * MIN);
  });

  it("is undefined with no live channel day to follow", () => {
    expect(dayEndMs([])).toBeUndefined();
    expect(dayEndMs([dayOf(1, FULL, "NoNumber" as never)])).toBeUndefined();
  });
});
