import {
  actOf,
  periodsOf,
  reach,
  SNOW_ROLL,
  SNOW_TILES,
  type Channel,
  type Drive,
  type StanPose,
} from "./stanActs";
import { ARM_FOLLOWS_EAR, layersOf } from "./stanArt";

// What each mood and scene does with his parts, held to Fire's formulas (`StanMoods.kt`, `StanScenes.kt`, `StanPoses.kt`, v1.0.0) at the times Fire
// would draw them.

const POSES: readonly StanPose[] = [
  "opening",
  "idle",
  "busy",
  "pleased",
  "shrug",
  "cheer",
  "dozing",
  "standby",
  "offAir",
  "noSignal",
  "trouble",
];

/** A channel read `seconds` into its loop, as `Animated`'s linear interpolation reads it. */
function read(c: Channel, seconds: number): number {
  const v = ((seconds * 1000) % c.periodMs) / c.periodMs;
  const { inputRange: x, outputRange: y } = c.keys;
  const i = x.findIndex((k) => k >= v);
  if (i <= 0) return y[0];
  return y[i - 1] + ((y[i] - y[i - 1]) * (v - x[i - 1])) / (x[i] - x[i - 1]);
}
const at = (d: Drive, seconds: number): number =>
  (d.gate ? read(d.gate, seconds) : 1) *
  d.terms.reduce((sum, t) => sum + read(t, seconds), 0);
const move = (pose: StanPose, id: string, talking = false) =>
  actOf(pose, talking).moves[id];

describe("Stan's acts", () => {
  it.each(POSES)(
    "%s moves only parts he has, and every loop it needs is listed once",
    (pose) => {
      const act = actOf(pose);
      const ids = layersOf(act.look).map((l) => l.id);
      for (const id of Object.keys(act.moves)) expect(ids).toContain(id);
      const periods = periodsOf(act);
      expect(new Set(periods).size).toBe(periods.length);
    },
  );

  it("the host's ears sway by 2 sin(1.3 t) degrees, one each way", () => {
    // Idle's period is 2 pi / 1.3 s; a quarter of it is the top of the sway.
    const quarter = Math.PI / 2 / 1.3;
    expect(at(move("idle", "earL").rot!, quarter)).toBeCloseTo(2, 1);
    expect(at(move("idle", "earR").rot!, quarter)).toBeCloseTo(-2, 1);
    expect(at(move("pleased", "earL").rot!, quarter)).toBeCloseTo(2, 1);
  });

  it("he blinks for 0.12 s every 3.7 s, pupils and all, and is open for the rest", () => {
    const eyes = move("idle", "eyes").sy!;
    const pupils = move("idle", "pupils").alpha!;
    expect(at(eyes, 0.05)).toBeCloseTo(0.1);
    expect(at(pupils, 0.05)).toBe(0);
    for (const s of [0.2, 1.5, 3.6]) {
      expect(at(eyes, s)).toBe(1);
      expect(at(pupils, s)).toBe(1);
    }
    // The same blink every loop.
    expect(at(eyes, 3.7 + 0.05)).toBeCloseTo(0.1);
  });

  it("Busy jiggles his ears 6 sin 9t + 3 sin 2.3t and the hand on the right ear's tip follows", () => {
    const right = move("busy", "earR").rot!;
    const arm = move("busy", "armR").rot!;
    for (const s of [0.1, 0.3, 1.1]) {
      const want = 6 * Math.sin(9 * s) + 3 * Math.sin(2.3 * s);
      expect(at(right, s)).toBeCloseTo(want, 0);
      expect(at(arm, s)).toBeCloseTo(want * ARM_FOLLOWS_EAR, 0);
    }
    expect(at(move("busy", "earL").rot!, 0.2)).toBeCloseTo(
      3.5 * Math.sin(9 * 0.2 + 1.4),
      0,
    );
    // The hand holds the tip, which is some 180 units from the shoulder: a degree of ear is about half a degree of arm.
    expect(ARM_FOLLOWS_EAR).toBeCloseTo(0.43, 2);
  });

  it("standby: busy ears while the picture comes in, calm ears for the clean one, and a pleased look from 2.3 s to 3.5 s", () => {
    const right = move("standby", "earR").rot!;
    // p = 1 s: busy 1. p = 3 s: busy .25.
    expect(right.gate && read(right.gate, 1)).toBe(1);
    expect(right.gate && read(right.gate, 3)).toBe(0.25);
    expect(right.gate && read(right.gate, 4)).toBe(1);
    expect(at(right, 3)).toBeCloseTo(
      0.25 * (6 * Math.sin(27) + 3 * Math.sin(6.9)),
      0,
    );
    const m = (id: string, s: number) => at(move("standby", id).alpha!, s);
    expect([m("mouth.tongue", 1), m("mouth.smile", 1), m("cheeks", 1)]).toEqual(
      [1, 0, 0],
    );
    expect([m("mouth.tongue", 3), m("mouth.smile", 3), m("cheeks", 3)]).toEqual(
      [0, 1, 1],
    );
    // His eyes: at the aerial (4, -8), or ahead (0, 1) while he looks.
    const gaze = (s: number) => [
      at(move("standby", "pupils").x!, s),
      at(move("standby", "pupils").y!, s),
    ];
    expect(gaze(1)).toEqual([0, 0]);
    expect(gaze(3)).toEqual([-4, 9]);
    expect(actOf("standby").look.gaze).toEqual([4, -8]);
  });

  it("the shrug: ears droop and lift, arms bob 5 sin 2.2t, eyes look about 6 sin 1.1t", () => {
    const s = 0.5;
    const droop = 3 * Math.sin(1.6 * s);
    expect(at(move("shrug", "earL").rot!, s)).toBeCloseTo(-0.55 * droop, 1);
    expect(at(move("shrug", "earR").rot!, s)).toBeCloseTo(0.55 * droop, 1);
    expect(at(move("shrug", "armL").y!, s)).toBeCloseTo(
      5 * Math.sin(2.2 * s),
      0,
    );
    expect(at(move("shrug", "pupils").x!, s)).toBeCloseTo(
      6 * Math.sin(1.1 * s),
      0,
    );
  });

  it("only the no-signal scene has the '?', bobbing 4 sin 3t and 5% larger and smaller", () => {
    for (const p of POSES) {
      expect(actOf(p).look.question === true).toBe(p === "noSignal");
    }
    const q = move("noSignal", "question");
    expect(at(q.y!, Math.PI / 6)).toBeCloseTo(4, 0);
    expect(at(q.scale!, Math.PI / 6)).toBeCloseTo(1.05, 2);
  });

  it("trouble: the leg kicks 43 + 8 sin 5t degrees, arms flail by 8 sin 6t, the mouth is 12 cos 8t high", () => {
    const s = 0.1;
    // A bigger kick angle swings the foot to the right, which is a turn the other way.
    expect(at(move("trouble", "legR").rot!, s)).toBeCloseTo(
      -8 * Math.sin(5 * s),
      0,
    );
    expect(at(move("trouble", "earL").rot!, s)).toBeCloseTo(
      3 * Math.sin(5 * s),
      0,
    );
    expect(at(move("trouble", "armL").y!, s)).toBeCloseTo(
      8 * Math.sin(6 * s),
      0,
    );
    expect(at(move("trouble", "armR").y!, s)).toBeCloseTo(
      -8 * Math.sin(6 * s),
      0,
    );
    expect(at(move("trouble", "mouth.wavy").sy!, s)).toBeCloseTo(
      Math.cos(8 * s),
      1,
    );
    expect(actOf("trouble").look).toMatchObject({
      legs: "kick",
      ears: "zig",
      arms: "flail",
      eyes: "x",
      bandage: true,
    });
  });

  it("three puffs of smoke share one 2.4 s loop a third apart: up 90, wider, and faded out as they reach the top", () => {
    for (const i of [0, 1, 2]) {
      const m = move("trouble", `smoke${i}`);
      // The puff that starts at the bottom of its climb at s = 2.4 (1 - i/3) mod 2.4.
      const start = (2.4 * (1 - i / 3)) % 2.4;
      const ph = (s: number) => ((((s - start) / 2.4) % 1) + 1) % 1;
      for (const s of [0.3, 1.1, 2.0]) {
        const p = ph(s);
        expect(at(m.y!, s)).toBeCloseTo(-p * 90, 0);
        expect(at(m.alpha!, s)).toBeCloseTo(0.5 * (1 - p), 1);
        expect(at(m.scale!, s)).toBeCloseTo((12 + p * 18) / 12, 1);
      }
    }
  });

  it("the static on his screen follows Fire's frames, and is gone at t = 3 s", () => {
    const snow = (pose: StanPose, s: number) => at(actOf(pose).snow!, s);
    // Standby: thick, clearing from 1.3 to 1.7, clean, flickering .85 / .25 from 3.9 to 4.4, thick again.
    expect(snow("standby", 0.5)).toBe(1);
    expect(snow("standby", 1.5)).toBeCloseTo(0.5, 1);
    expect(snow("standby", 3)).toBe(0);
    const flicker = [3.95, 3.97, 4.0, 4.02, 4.05, 4.07, 4.1].map((s) =>
      snow("standby", s),
    );
    expect(new Set(flicker.map((n) => Math.round(n * 100)))).toEqual(
      new Set([85, 25]),
    );
    expect(snow("standby", 4.6)).toBe(1);
    // No signal: clean until 5.3 s, then .7 / .2.
    expect(snow("noSignal", 2)).toBe(0);
    const nsFlick = [5.31, 5.35, 5.4, 5.45, 5.5].map((s) =>
      Math.round(snow("noSignal", s) * 10),
    );
    expect(new Set(nsFlick)).toEqual(new Set([7, 2]));
    // Trouble: .8 for the first .25 s, .5 from 1.4 to 1.55, clean between.
    expect(snow("trouble", 0.1)).toBe(0.8);
    expect(snow("trouble", 1.45)).toBe(0.5);
    expect(snow("trouble", 2)).toBe(0);
    expect(snow("trouble", 3.2 + 0.1)).toBe(0.8);
  });

  it("the tile changes every 1/14 s through six, one shown at a time", () => {
    const shown = (s: number) => SNOW_TILES.map((c) => read(c, s)).join("");
    expect(shown(0.01)).toBe("100000");
    expect(shown(1 / 14 + 0.01)).toBe("010000");
    expect(shown(5 / 14 + 0.01)).toBe("000001");
    expect(SNOW_TILES[0].periodMs).toBe(429);
    expect(SNOW_ROLL.periodMs).toBe(1111);
  });

  it("Cheer bounces both arms and ears on 6 sin 8t and 4 sin 8t", () => {
    const s = Math.PI / 16;
    expect(at(move("cheer", "armL").y!, s)).toBeCloseTo(6, 0);
    expect(at(move("cheer", "armR").y!, s)).toBeCloseTo(6, 0);
    expect(at(move("cheer", "earL").rot!, s)).toBeCloseTo(4, 0);
    expect(at(move("cheer", "earR").rot!, s)).toBeCloseTo(-4, 0);
  });

  it("a sleeper breathes: cap 3 b degrees, right ear 1.5 b, the O of his mouth 6.5 + 1.5 b", () => {
    const top = Math.PI / 2 / 1.5;
    for (const pose of ["dozing", "offAir"] as const) {
      expect(at(move(pose, "cap").rot!, top)).toBeCloseTo(3, 1);
      expect(at(move(pose, "earR").rot!, top)).toBeCloseTo(1.5, 1);
      expect(at(move(pose, "mouth.o").scale!, top)).toBeCloseTo(8 / 6.5, 2);
    }
    // Only the off-air sleeper has his teddy; the dozing one's arms rest.
    expect(actOf("offAir").look).toMatchObject({ bear: true, arms: "bear" });
    expect(actOf("dozing").look).toMatchObject({ arms: "rest" });
  });

  it("a line being said flips his mouth between a smile and an O every 0.1 s, but not when busy or asleep", () => {
    for (const pose of ["idle", "pleased", "shrug", "cheer"] as const) {
      const act = actOf(pose, true);
      expect(act.look.mouths).toEqual(["smile", "talk"]);
      const smile = act.moves["mouth.smile"].alpha!;
      const o = act.moves["mouth.talk"].alpha!;
      expect([at(smile, 0.05), at(o, 0.05)]).toEqual([1, 0]);
      expect([at(smile, 0.15), at(o, 0.15)]).toEqual([0, 1]);
      expect([at(smile, 0.25), at(o, 0.25)]).toEqual([1, 0]);
    }
    for (const pose of ["busy", "dozing", "standby", "offAir"] as const) {
      expect(actOf(pose, true)).toEqual(actOf(pose, false));
    }
  });

  it("gates and sums reach as far as their parts can", () => {
    expect(reach(move("standby", "earR").rot!)).toBeCloseTo(9);
    expect(reach(move("idle", "earL").rot!)).toBeCloseTo(2);
  });

  it("the opening: his legs grow and he rises on them, and his feet stay where they are", () => {
    const act = actOf("opening");
    // Fire: y = 650 - (102 + h) * 1.5 at a scale of 1.5, so he is 64 - h units lower than when standing; the legs are h long; the feet are at 82 + h.
    expect(at(act.lift!.y!, 0)).toBeCloseTo(64, 5);
    expect(at(act.lift!.y!, 3)).toBeCloseTo(0, 5);
    expect(at(act.moves.legs.sy!, 0)).toBeCloseTo(0, 5);
    expect(at(act.moves.legs.sy!, 3)).toBeCloseTo(1, 5);
    for (const s of [0, 0.5, 1.2, 1.3, 2, 5]) {
      expect(at(act.lift!.y!, s) + at(act.moves.feet.y!, s)).toBeCloseTo(0, 5);
    }
    expect(at(act.lift!.y!, 1.3)).toBeLessThan(0);
  });

  it("the opening's face: asleep to .6 s, eyes opening to .8 s, then happy from 1.3 s, with the mouth to match", () => {
    const act = actOf("opening");
    const shown = (id: string, s: number) => at(act.moves[id].alpha!, s);
    expect([0.3, 0.9, 2].map((s) => shown("eyes.sleep", s))).toEqual([1, 0, 0]);
    expect([0.3, 0.9, 2].map((s) => shown("eyes", s))).toEqual([0, 1, 0]);
    expect([0.3, 0.9, 2].map((s) => shown("eyes.happy", s))).toEqual([0, 0, 1]);
    expect([0.3, 0.9, 2].map((s) => shown("mouth.o", s))).toEqual([1, 0, 0]);
    expect([0.3, 0.9, 2].map((s) => shown("mouth.small", s))).toEqual([
      0, 1, 0,
    ]);
    expect([0.3, 0.9, 2].map((s) => shown("mouth.smile", s))).toEqual([
      0, 0, 1,
    ]);
    // The pupils are drawn once the eyes are more than half open (.7 s).
    expect([0.65, 0.75, 1.4].map((s) => shown("pupils", s))).toEqual([0, 1, 0]);
    const eyes = act.moves.eyes.sy!;
    expect(at(eyes, 0.6)).toBeCloseTo(1.5 / 16, 5);
    expect(at(eyes, 0.7)).toBeCloseTo(0.5, 2);
    expect(at(eyes, 0.8)).toBeCloseTo(1, 5);
  });

  it("the opening waves from 1.25 s with 4 sin 5t ears from 1 s, the ears settling in by 1.4 s", () => {
    const act = actOf("opening");
    expect([1, 1.2, 1.3, 3].map((s) => at(act.moves.armR.alpha!, s))).toEqual([
      0, 0, 1, 1,
    ]);
    expect(at(act.moves.armL.alpha!, 1.1)).toBe(0);
    expect(at(act.moves.armL.alpha!, 1.3)).toBe(1);
    // A quarter into the third sway (2 pi / 5 s each), past the ramp: the full 4 degrees, one each way.
    const quarter = (2 * 2 * Math.PI) / 5 + Math.PI / 2 / 5;
    expect(at(act.moves.earL.rot!, quarter)).toBeCloseTo(4, 1);
    expect(at(act.moves.earR.rot!, quarter)).toBeCloseTo(-4, 1);
    expect(at(act.moves.earL.rot!, 0.5)).toBe(0);
    expect(Math.abs(at(act.moves.earL.rot!, 1.2))).toBeLessThan(2.1);
  });

  it("the opening's waving hand follows Fire's path, from a shoulder that stays put", () => {
    const { rot, reachOut } = actOf("opening").moves.armR;
    // The transform as `Stan.tsx` lists it, about the shoulder: stretch along the drawn arm, then turn.
    const placed = (x: number, y: number, s: number) => {
      const axis = (reachOut!.deg * Math.PI) / 180;
      const [px, py] = [x - 116, y + 10];
      const along =
        (px * Math.cos(axis) + py * Math.sin(axis)) * at(reachOut!.by, s);
      const across = -px * Math.sin(axis) + py * Math.cos(axis);
      const a = axis + (at(rot!, s) * Math.PI) / 180;
      return [
        116 + along * Math.cos(a) - across * Math.sin(a),
        -10 + along * Math.sin(a) + across * Math.cos(a),
      ];
    };
    for (let s = 1.3; s < 6.3; s += 0.05) {
      const [hx, hy] = placed(170, -69, s);
      expect(
        Math.hypot(
          hx - (170 + 14 * Math.sin(7 * s)),
          hy - (-74 + 5 * Math.cos(14 * s)),
        ),
      ).toBeLessThan(2);
      const [rx, ry] = placed(116, 0, s);
      expect(Math.hypot(rx - 116, ry)).toBeLessThan(5);
    }
  });
});
