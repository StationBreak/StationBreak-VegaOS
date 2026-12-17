import {
  ACTIONS_MS,
  BANNER_MS,
  COLD_PLAY_TIMEOUT_MS,
  FLIP_RELEASE_FALLBACK_MS,
  FLIP_REPEAT_DELAY_MS,
  FLIP_REPEAT_EVERY_MS,
  MIN_SNOW_MS,
  PLAY_TIMEOUT_MS,
  SETTLE_MS,
  SLATE_HOLD_MS,
  STAND_IN_ATTEMPTS,
  STAND_IN_THRESHOLD_MS,
  snowLeftMs,
} from "./liveTimings";

// The Fire's LiveTimings at tag v1.0.0 (2bb2001): bannerLinger 4 s, minSnow 500 ms, flipSettle 400 ms, flipRepeatDelay 400 ms,
// flipRepeatEvery 250 ms, flipReleaseFallback 1 s.
describe("flip timings are the Fire's v1.0.0", () => {
  it("pins every value", () => {
    expect(BANNER_MS).toBe(4000);
    expect(ACTIONS_MS).toBe(4000);
    expect(MIN_SNOW_MS).toBe(500);
    expect(SETTLE_MS).toBe(400);
    expect(FLIP_REPEAT_DELAY_MS).toBe(400);
    expect(FLIP_REPEAT_EVERY_MS).toBe(250);
    expect(FLIP_RELEASE_FALLBACK_MS).toBe(1000);
  });

  it("pins the dead-item values: slateHold 3 s, standInThreshold 30 min, standInAttempts 2", () => {
    expect(SLATE_HOLD_MS).toBe(3000);
    expect(STAND_IN_THRESHOLD_MS).toBe(1_800_000);
    expect(STAND_IN_ATTEMPTS).toBe(2);
  });

  // TuneController.kt: PLAYING_TIMEOUT times a play, a stall, a resume and a seek alike; COLD_PLAYING_TIMEOUT the first play of the process.
  it("pins the playback timeouts: 20 s, and 45 s for the first play", () => {
    expect(PLAY_TIMEOUT_MS).toBe(20_000);
    expect(COLD_PLAY_TIMEOUT_MS).toBe(45_000);
  });

  it("the snow has what is left of its minimum, none for a straight cut", () => {
    expect(snowLeftMs(1000, 1100)).toBe(400);
    expect(snowLeftMs(1000, 1500)).toBe(0);
    expect(snowLeftMs(1000, 9000)).toBe(0);
    expect(snowLeftMs(null, 1000)).toBe(0);
  });
});
