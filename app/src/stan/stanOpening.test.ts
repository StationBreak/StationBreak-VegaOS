import {
  fadeAt,
  legsAt,
  OPENING_END_S,
  OPENING_TITLE_IN_S,
  openingDissolveMs,
  openingDwellSeconds,
  openingRemainingSeconds,
  titleAt,
} from "./stanOpening";
import { STILL_SECONDS } from "./stanMotion";

// The opening's numbers and its hand-over, held to Fire's (`StanScenes.kt` `opening`, `StanOpeningTiming.kt`, `StanOpeningTimingTest.kt`, v1.0.0).

describe("the opening's loop", () => {
  it("his legs grow from 1 s to 1.5 s, spring a little past 64 and settle on it", () => {
    expect(legsAt(0)).toBeCloseTo(0, 9);
    expect(legsAt(1)).toBeCloseTo(0, 9);
    expect(legsAt(1.5)).toBeCloseTo(64, 9);
    expect(legsAt(6)).toBeCloseTo(64, 9);
    expect(
      Math.max(...[1.2, 1.25, 1.3, 1.35, 1.4].map(legsAt)),
    ).toBeGreaterThan(64);
  });

  it("the name comes in station, break, tagline, rising 18 units into place, and is whole when the dwell ends", () => {
    expect(titleAt(1.4)).toEqual({
      station: 0,
      break: 0,
      tagline: 0,
      offsetY: 18,
    });
    expect(titleAt(1.6).station).toBeCloseTo(0.5, 9);
    expect(titleAt(1.6).break).toBe(0);
    expect(titleAt(1.8).offsetY).toBe(0);
    expect(titleAt(2.2).break).toBe(1);
    expect(titleAt(2.2).tagline).toBe(0);
    const settled = titleAt(OPENING_TITLE_IN_S);
    expect([
      settled.station,
      settled.break,
      settled.tagline,
      settled.offsetY,
    ]).toEqual([1, 1, 1, 0]);
    expect(titleAt(OPENING_TITLE_IN_S - 0.1).tagline).toBeLessThan(1);
  });

  it("the picture is all there until 5.6 s and gone at 6.2 s, and the still frame (3 s) is whole", () => {
    expect(fadeAt(5.6)).toBe(1);
    expect(fadeAt(5.9)).toBeCloseTo(0.5, 9);
    expect(fadeAt(OPENING_END_S)).toBe(0);
    expect(fadeAt(STILL_SECONDS)).toBe(1);
    const still = titleAt(STILL_SECONDS);
    expect([still.station, still.break, still.tagline]).toEqual([1, 1, 1]);
  });
});

describe("handing over", () => {
  it("a dwell never longer than the run, and until the name is in", () => {
    expect(openingDwellSeconds(false)).toBe(OPENING_TITLE_IN_S);
    expect(openingDwellSeconds(false)).toBeLessThanOrEqual(OPENING_END_S);
  });

  it("an app ready early waits only until the name is in", () => {
    const dwell = openingDwellSeconds(false);
    expect(openingRemainingSeconds(0, true, false, false)).toBeCloseTo(
      dwell,
      9,
    );
    expect(openingRemainingSeconds(1, true, false, false)).toBeCloseTo(
      dwell - 1,
      9,
    );
    expect(openingRemainingSeconds(dwell, true, false, false)).toBe(0);
  });

  it("an app ready late leaves at once, with no wait added", () => {
    expect(openingRemainingSeconds(4, true, false, false)).toBe(0);
    expect(openingRemainingSeconds(30, true, false, false)).toBe(0);
  });

  it("an app not ready keeps playing, even past the run's end and with a key", () => {
    for (const s of [0, 6.2, 60]) {
      expect(openingRemainingSeconds(s, false, false, false)).toBeNull();
    }
    expect(openingRemainingSeconds(0.1, false, false, true)).toBeNull();
  });

  it("a key skips at once when the app is ready", () => {
    expect(openingRemainingSeconds(0.1, true, false, true)).toBe(0);
  });

  it("reduced motion dwells a second once ready, and does not dissolve", () => {
    expect(openingDwellSeconds(true)).toBe(1);
    expect(openingRemainingSeconds(0, true, true, false)).toBe(1);
    expect(openingRemainingSeconds(2, true, true, false)).toBe(0);
    expect(openingRemainingSeconds(0, false, true, false)).toBeNull();
    expect(openingRemainingSeconds(0.2, true, true, true)).toBe(0);
    expect(openingDissolveMs(false)).toBe(300);
    expect(openingDissolveMs(true)).toBe(0);
  });
});
