import { formatRange } from "../guide/guideDetails";
import type { ProgramInfo } from "../guide/guideModel";
import { bannerMeta, episodeLine, minutesLeft } from "./bannerText";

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

describe("episodeLine (the Fire's ProgramText.episodeLine: the numbers that are known, then the episode's title)", () => {
  const info = (over: Partial<ProgramInfo>): ProgramInfo => ({
    title: "Pilot",
    seriesName: "The Show",
    kind: "Episode",
    seasonNumber: 2,
    episodeNumber: 5,
    productionYear: null,
    runtimeMs: null,
    ...over,
  });

  it("is S2 E5 · title with both numbers", () => {
    expect(episodeLine(info({}))).toBe("S2 E5 · Pilot");
  });

  it("gives the season alone, or the episode alone, when only one is known", () => {
    expect(episodeLine(info({ episodeNumber: null }))).toBe("S2 · Pilot");
    expect(episodeLine(info({ seasonNumber: null }))).toBe("E5 · Pilot");
  });

  it("is the title alone when no number is known", () => {
    expect(episodeLine(info({ seasonNumber: null, episodeNumber: null }))).toBe(
      "Pilot",
    );
  });

  it("is none for a movie, and for an episode with no known series (its title is already the banner's)", () => {
    expect(episodeLine(info({ kind: "Movie" }))).toBeNull();
    expect(episodeLine(info({ seriesName: null }))).toBeNull();
  });
});
