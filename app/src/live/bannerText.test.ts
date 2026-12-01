import { formatRange } from "../guide/guideDetails";
import { bannerMeta, minutesLeft } from "./bannerText";

// The banner's second line, as the Fire's banner writes it (94c4c413: `ProgramText.slot`, `BannerText.minutesLeft`,
// `ProgramText.minutesUntil`): the slot and the minutes left, the minutes counted as the clock and the slot read.

const MIN = 60_000;
const T = Date.UTC(2026, 6, 1, 20, 0, 0);

describe("minutesLeft (the Fire's minutesUntil: both cut to the minute, at least 1 until the end, 0 from it)", () => {
  it("counts the clock's minute against the slot's: a programme ending at :51:40 has 22 minutes left at :29", () => {
    const end = T + 51 * MIN + 40_000;
    expect(minutesLeft(T, end, T + 29 * MIN)).toBe(22);
  });

  it("is at least 1 until the end, and 0 from then on", () => {
    const end = T + 30 * MIN;
    expect(minutesLeft(T, end, end - 1_000)).toBe(1);
    expect(minutesLeft(T, end, end - 59_000)).toBe(1);
    expect(minutesLeft(T, end, end)).toBe(0);
    expect(minutesLeft(T, end, end + MIN)).toBe(0);
  });

  it("counts from the start before the programme starts", () => {
    expect(minutesLeft(T, T + 30 * MIN, T - 10 * MIN)).toBe(30);
  });
});

describe("bannerMeta", () => {
  it("is the slot and the minutes left", () => {
    expect(bannerMeta(T, T + 30 * MIN, T + 8 * MIN)).toBe(
      `${formatRange(T, T + 30 * MIN)} · 22 min left`,
    );
  });

  it("says 1 min left in the last minute", () => {
    expect(bannerMeta(T, T + 30 * MIN, T + 30 * MIN - 5_000)).toBe(
      `${formatRange(T, T + 30 * MIN)} · 1 min left`,
    );
  });
});
