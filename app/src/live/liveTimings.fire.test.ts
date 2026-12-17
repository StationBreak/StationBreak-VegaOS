import {
  BANNER_MS,
  FLIP_RELEASE_FALLBACK_MS,
  FLIP_REPEAT_DELAY_MS,
  FLIP_REPEAT_EVERY_MS,
  MIN_SNOW_MS,
  SETTLE_MS,
  snowLeftMs,
} from "./liveTimings";

// The Fire's LiveTimings at tag v1.0.0 (2bb2001): bannerLinger 4 s, minSnow 500 ms, flipSettle 400 ms, flipRepeatDelay 400 ms,
// flipRepeatEvery 250 ms, flipReleaseFallback 1 s.
describe("flip timings are the Fire's v1.0.0", () => {
  it("pins every value", () => {
    expect(BANNER_MS).toBe(4000);
    expect(MIN_SNOW_MS).toBe(500);
    expect(SETTLE_MS).toBe(400);
    expect(FLIP_REPEAT_DELAY_MS).toBe(400);
    expect(FLIP_REPEAT_EVERY_MS).toBe(250);
    expect(FLIP_RELEASE_FALLBACK_MS).toBe(1000);
  });

  it("the snow has what is left of its minimum, none for a straight cut", () => {
    expect(snowLeftMs(1000, 1100)).toBe(400);
    expect(snowLeftMs(1000, 1500)).toBe(0);
    expect(snowLeftMs(1000, 9000)).toBe(0);
    expect(snowLeftMs(null, 1000)).toBe(0);
  });
});
