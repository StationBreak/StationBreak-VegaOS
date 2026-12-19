import {
  blocksLit,
  HOST_BOB,
  hopAt,
  keys,
  periodOf,
  sawKeys,
  sineKeys,
  starPath,
  stillValue,
  zAt,
} from "./stanMotion";

// The Fire's scenes (`StanScenes.kt`, `StanMoods.kt`, v1.0.0) as keyframes: the numbers they hold, not the drawing.
const at = (k: { inputRange: number[]; outputRange: number[] }, v: number) =>
  k.outputRange[k.inputRange.indexOf(v)];

describe("Stan's motion", () => {
  it("a sine starts in the middle and rises, as Fire's `mid + amp * sin(w t)`", () => {
    const k = sineKeys(-2.5, 2.5);
    expect(at(k, 0)).toBeCloseTo(0);
    expect(at(k, 0.25)).toBeCloseTo(2.5);
    expect(at(k, 0.75)).toBeCloseTo(-2.5);
    expect(at(k, 1)).toBeCloseTo(0);
    // hi below lo runs the other way (the sleeper's lift is up while he breathes in).
    expect(at(sineKeys(3, -3), 0.25)).toBeCloseTo(-3);
    // A phase is in turns: Fire's `sin(t + 2.1 i)` starts that far along.
    expect(at(sineKeys(0, 1, 0.25), 0)).toBeCloseTo(1);
  });

  it("a step is made in a few milliseconds either side of its edge, and keeps the rest of its loop flat", () => {
    const k = keys((v) => (v < 0.5 ? 0 : 1), [0.5]);
    expect(k.inputRange).toContain(0.5);
    expect(k.outputRange[k.inputRange.indexOf(0.5 - 1e-3)]).toBe(0);
    expect(k.outputRange[k.inputRange.indexOf(0.5)]).toBe(1);
  });

  it("keyframes rise strictly, as Animated needs", () => {
    for (const k of [
      sineKeys(0, 1),
      sawKeys(zAt as never, 1 / 3),
      sawKeys(zAt as never, 2 / 3),
    ]) {
      k.inputRange
        .slice(1)
        .forEach((v, i) => expect(v).toBeGreaterThan(k.inputRange[i]));
    }
  });

  it("three Zs share one loop a third apart and each starts again at the top of its climb", () => {
    const alpha = (ph: number) => zAt(ph).alpha;
    const second = sawKeys(alpha, 1 / 3);
    // At v = 0 it is a third of the way up; just before its wrap it is nearly at the top, and at the wrap it is back at the start.
    expect(at(second, 0)).toBeCloseTo(Math.sin(Math.PI / 3));
    const wrap =
      second.inputRange.find(
        (v, i) => second.outputRange[i] < 1e-6 && v > 0.1 && v < 0.9,
      ) ?? -1;
    expect(wrap).toBeCloseTo(2 / 3);
    expect(zAt(0)).toMatchObject({ dx: 0, dy: -0, size: 34, alpha: 0 });
    expect(zAt(1)).toMatchObject({ dx: 110, dy: -150, size: 84 });
  });

  it("reduced motion holds Fire's still frame, t = 3 s", () => {
    expect(stillValue(4000)).toBeCloseTo(0.75);
    expect(stillValue(2000)).toBeCloseTo(0.5);
    expect(periodOf(3)).toBe(2094);
  });

  it("the stand-by counter climbs to seven, holds for three beats, then goes dark", () => {
    expect([0, 3, 6, 7, 8, 9, 10, 11].map(blocksLit)).toEqual([
      0, 3, 6, 7, 7, 7, 0, 1,
    ]);
  });

  it("the host's bob and hop follow Fire's `bob`", () => {
    expect(HOST_BOB.idle.y(0.25)).toBeCloseTo(2);
    expect(HOST_BOB.cheer.y(0.5)).toBeCloseTo(-10);
    expect(HOST_BOB.cheer.y(0)).toBeCloseTo(0);
    // Dozing sits 16 lower and is lifted as he breathes in (`SIT_DROP - (sy - 1) * SLEEP_LIFT / SLATE_SCALE`).
    expect(HOST_BOB.dozing.y(0)).toBeCloseTo(16);
    expect(HOST_BOB.dozing.y(0.25)).toBeCloseTo(16 - (0.014 * 230) / 1.72);
    // One hop in the first 0.3 s of 0.6 s, then still.
    expect(hopAt(0.25)).toBeCloseTo(-14 * Math.sin(0.15 * 10.5));
    expect(hopAt(0.75)).toBe(0);
  });

  it("a star is a four-point path: a tip a radius out on each side", () => {
    const d = starPath(0, 0, 10);
    expect(d.startsWith("M0 -10 L")).toBe(true);
    expect(d).toContain("L10 0 L");
    expect(d).toContain("L0 10 L");
    expect(d).toContain("L-10 0 L");
    expect(d.endsWith("Z")).toBe(true);
  });
});
