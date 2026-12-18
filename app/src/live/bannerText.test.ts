import { formatRange } from "../guide/guideDetails";
import { bannerMeta, joinedText, minutesLeft } from "./bannerText";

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

describe("minutesLeft: more edges", () => {
  it("a programme over an hour counts them all (90 minutes in a 90-minute block)", () => {
    expect(minutesLeft(T, T + 90 * MIN, T)).toBe(90);
    expect(minutesLeft(T, T + 90 * MIN, T + 30 * MIN)).toBe(60);
  });

  it("a clock mid-minute and a start off the minute boundary: both are cut to the minute", () => {
    const start = T + 7_000; // 20:00:07
    const end = start + 30 * MIN; // 20:30:07
    // 20:05:57 reads as 20:05 and the slot ends at 20:30: 25 minutes, though 24 min 10 s remain.
    expect(minutesLeft(start, end, start + 5 * MIN + 50_000)).toBe(25);
    // The next minute of the clock: 24.
    expect(minutesLeft(start, end, T + 6 * MIN)).toBe(24);
  });

  it("the block timer can hand over a few ms before the block starts: counted from the start, the whole length", () => {
    expect(minutesLeft(T, T + 30 * MIN, T - 40)).toBe(30);
  });
});

// The Fire's banner writes its slot with `ProgramText.slot` (CableBanner.kt:260-262), which is the panel's slot without the weekday.
describe("bannerMeta", () => {
  const local = (h: number, m: number) => new Date(2026, 6, 6, h, m).getTime();

  it("is the Fire's slot, no weekday, and the minutes left", () => {
    expect(bannerMeta(local(20, 0), local(20, 30), local(20, 8))).toBe(
      "8:00 – 8:30 PM · 22 min left",
    );
  });

  it("says 1 min left in the last minute", () => {
    expect(bannerMeta(local(20, 0), local(20, 30), local(20, 30) - 5_000)).toBe(
      "8:00 – 8:30 PM · 1 min left",
    );
  });

  it("with the slot switch off it is the guide's earlier form (both meridiems, a hyphen)", () => {
    expect(bannerMeta(local(20, 0), local(20, 30), local(20, 8), false)).toBe(
      `${formatRange(local(20, 0), local(20, 30))} · 22 min left`,
    );
  });
});

describe("joinedText (the Fire's BannerText.joined: whole minutes, 'Just started' under one)", () => {
  it("is null when there is no join", () => {
    expect(joinedText(null)).toBeNull();
  });

  it("says Just started under a minute, and N min in from a whole minute, rounding down", () => {
    expect(joinedText(0)).toBe("Just started");
    expect(joinedText(59_999)).toBe("Just started");
    expect(joinedText(MIN)).toBe("1 min in");
    expect(joinedText(12 * MIN + 59_000)).toBe("12 min in");
  });

  it("sits between the slot and the minutes left, and neither is lost", () => {
    const meta = bannerMeta(
      T,
      T + 30 * MIN,
      T + 12 * MIN,
      true,
      true,
      12 * MIN,
    );
    expect(meta).toMatch(/ · 12 min in · 18 min left$/);
    expect(bannerMeta(T, T + 30 * MIN, T, true, true, null)).toMatch(
      / · 30 min left$/,
    );
    expect(bannerMeta(T, T + 30 * MIN, T, true, false, 5 * MIN)).toMatch(
      / · 5 min in$/,
    );
  });
});
