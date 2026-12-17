import { bannerNumber, bannerProgress } from "./TuneBanner";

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
});
