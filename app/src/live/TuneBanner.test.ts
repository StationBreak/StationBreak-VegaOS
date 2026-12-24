import {
  bannerNumber,
  bannerProgress,
  bannerSpoken,
  type TuneBannerData,
} from "./TuneBanner";

describe("the tune banner's pure parts", () => {
  it("writes the channel number with two digits at least, as Fire does", () => {
    expect(bannerNumber(1)).toBe("01");
    expect(bannerNumber(41)).toBe("41");
    expect(bannerNumber(105)).toBe("105");
  });

  it("measures how far into its slot the programme is, clamped to the line", () => {
    expect(bannerProgress(1000, 3000, 2000)).toBe(0.5);
    expect(bannerProgress(1000, 3000, 500)).toBe(0);
    expect(bannerProgress(1000, 3000, 9000)).toBe(1);
    expect(bannerProgress(null, null, 2000)).toBe(0);
    expect(bannerProgress(3000, 3000, 3000)).toBe(0);
  });

  const on: TuneBannerData = {
    channel: 5,
    name: "Toons",
    markKey: null,
    title: "A Show",
    episode: null,
    meta: null,
    startMs: 0,
    endMs: 30 * 60_000,
    label: "now",
    next: null,
  };

  it("speaks the channel, the title and the minutes left, as Fire does", () => {
    expect(bannerSpoken(on, 8 * 60_000)).toBe(
      "05 Toons, A Show, 22 minutes left",
    );
    expect(bannerSpoken(on, 29 * 60_000)).toBe(
      "05 Toons, A Show, 1 minute left",
    );
  });

  it("speaks no minutes for what comes next, or for a channel with nothing to name", () => {
    expect(bannerSpoken({ ...on, label: "upNext" }, 0)).toBe(
      "05 Toons, A Show",
    );
    expect(
      bannerSpoken(
        { ...on, title: null, startMs: null, endMs: null, label: null },
        0,
      ),
    ).toBe("05 Toons");
  });
});
