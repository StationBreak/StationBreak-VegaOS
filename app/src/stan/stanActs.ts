// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { ARM_FOLLOWS_EAR, type Look } from "./stanArt";
import type { StanMood } from "./stanCues";
import {
  keys,
  periodOf,
  sawKeys,
  sineKeys,
  type Keys,
  type StanScene,
} from "./stanMotion";

// What each of Stan's moods and scenes does with his parts, as data (Fire `StanMoods.kt`, `StanScenes.kt`, `StanPoses.kt`, v1.0.0). Fire redraws him
// from a clock every frame. Here each moving part is a layer (`stanArt.ts`) and its move is a `Drive`: a value over a loop, sampled into keyframes,
// so `Stan.tsx` runs it on the native driver with no JavaScript per frame. A Drive is the sum of its channels, times its gate when it has one (the
// standby ear jiggles `busy * (6 sin 9t + 3 sin 2.3t)`). No React or react-native imports.

/** A value over one loop of `periodMs`, in the units of what it drives (degrees, Stan's units, a scale, an opacity). */
export interface Channel {
  readonly periodMs: number;
  readonly keys: Keys;
}

export interface Drive {
  readonly terms: readonly Channel[];
  readonly gate?: Channel;
}

/** What a layer does: turn (degrees, about the layer's origin), shift, stretch tall, scale about the origin, fade. */
export interface Move {
  readonly rot?: Drive;
  readonly x?: Drive;
  readonly y?: Drive;
  readonly sy?: Drive;
  readonly scale?: Drive;
  readonly alpha?: Drive;
}

export interface Act {
  readonly look: Look;
  /** By layer id. */
  readonly moves: Readonly<Record<string, Move>>;
  /** How much static is on his screen, 0 to 1 (and how far his face is faded out by it). */
  readonly snow?: Drive;
}

/** Everything Stan can be: a host's mood or a station card's scene. */
export type StanPose = StanMood | StanScene;

const TAU = 2 * Math.PI;
const NUDGE = 1e-6;

/** Fire's `amp * sin(rate t + phase)` as a channel; a negative `amp` runs it the other way. */
const sine = (rate: number, amp: number, phase = 0): Channel => ({
  periodMs: periodOf(rate),
  keys: sineKeys(-amp, amp, phase / TAU),
});
/** `lo` to `hi` and back, on the sine of `rate`. */
const swing = (rate: number, lo: number, hi: number): Channel => ({
  periodMs: periodOf(rate),
  keys: sineKeys(lo, hi),
});
/** `f(seconds into the loop)`, which jumps at `edges` (seconds): the jump is made in a few milliseconds. */
const stepped = (
  periodMs: number,
  f: (s: number) => number,
  edges: readonly number[],
): Channel => {
  const seconds = periodMs / 1000;
  return {
    periodMs,
    keys: keys(
      // At the end of the loop, the value just before it wraps.
      (v) => f(Math.min(v * seconds, seconds - 1e-9)),
      edges.map((e) => e / seconds + NUDGE),
    ),
  };
};
/** The seconds in (from, to) at which `sin(rate * s)` crosses zero: where a flicker of the static flips. */
const flips = (from: number, to: number, rate: number): number[] => {
  const at: number[] = [];
  for (
    let k = Math.ceil((from * rate) / Math.PI);
    (k * Math.PI) / rate < to;
    k++
  ) {
    at.push((k * Math.PI) / rate);
  }
  return at;
};

/** The static's tile changes every 1/14 s through six, and its bar rolls down his screen every 1/.9 s (Fire `tile`, `roll`). Tile `i` is shown (1) or not (0). */
const TILES = 6;
const TILE_PERIOD_MS = Math.round((TILES / 14) * 1000);
export const SNOW_TILES: readonly Channel[] = Array.from(
  { length: TILES },
  (_, i) =>
    stepped(
      TILE_PERIOD_MS,
      (s) => (Math.min(TILES - 1, Math.floor(s * 14)) === i ? 1 : 0),
      Array.from({ length: TILES - 1 }, (_, k) => (k + 1) / 14),
    ),
);
export const SNOW_ROLL: Channel = {
  periodMs: Math.round(1000 / 0.9),
  keys: keys((v) => v),
};

const drive = (...terms: Channel[]): Drive => ({ terms });
const scaled = (d: Drive, by: number): Drive => ({
  ...d,
  terms: d.terms.map((t) => ({
    ...t,
    keys: {
      inputRange: t.keys.inputRange,
      outputRange: t.keys.outputRange.map((n) => n * by),
    },
  })),
});

/** The loop the largest value of `d` can reach, in either direction. */
export function reach(d: Drive): number {
  const top = (c: Channel) => Math.max(...c.keys.outputRange.map(Math.abs));
  return (
    d.terms.reduce((sum, t) => sum + top(t), 0) * (d.gate ? top(d.gate) : 1)
  );
}

/** The loops an act runs on, each once. */
export function periodsOf(act: Act): number[] {
  const drives = [
    ...Object.values(act.moves).flatMap((m) => Object.values(m) as Drive[]),
    ...(act.snow ? [act.snow] : []),
  ];
  const all = [
    ...drives.flatMap((d) => [...d.terms, ...(d.gate ? [d.gate] : [])]),
    // The static's own two loops: the tile in turn, and the bar rolling down.
    ...(act.snow ? [SNOW_ROLL, ...SNOW_TILES] : []),
  ];
  return [...new Set(all.map((c) => c.periodMs))];
}

// The tuning Stan (standby, the Busy host): the ears jiggle, and the right hand holds the right ear's tip, so its arm turns with it.
const tuning = (busy?: Channel): Record<string, Move> => {
  const right = { terms: [sine(9, 6), sine(2.3, 3)], gate: busy };
  return {
    earR: { rot: right },
    earL: { rot: { terms: [sine(9, 3.5, 1.4)], gate: busy } },
    armR: { rot: scaled(right, ARM_FOLLOWS_EAR) },
  };
};

/** The blink: every 3.7 s the eyes close for .12 s, pupils and all (Fire's `open = .1`). */
const BLINK = {
  eyes: { sy: drive(stepped(3700, (s) => (s < 0.12 ? 0.1 : 1), [0.12])) },
  pupils: {
    alpha: drive(stepped(3700, (s) => (s < 0.12 ? 0 : 1), [0.12])),
  },
};

/** A standing Stan, his ears swaying a little (Fire `standing`). */
const swaying = (amp: number, rate: number): Record<string, Move> => ({
  earL: { rot: drive(sine(rate, amp)) },
  earR: { rot: drive(sine(rate, -amp)) },
});

/** The shrug (Fire `shrugging`): ears drooping and lifting, arms bobbing, eyes looking about. */
const shrugging = (): Record<string, Move> => {
  const droop = sine(1.6, 3);
  // An ear's end is 98 units from its base, so a unit down is a little over half a degree.
  const lift = (by: number) => ({ rot: scaled(drive(droop), by) });
  return {
    earL: lift(-0.55),
    earR: lift(0.55),
    armL: { y: drive(sine(2.2, 5)) },
    armR: { y: drive(sine(2.2, 5)) },
    pupils: { x: drive(sine(1.1, 6)) },
  };
};

/** Asleep (Fire `asleep`): breathing turns the cap, lifts the right ear and swells the O of his mouth; `b` is sin 1.5t. */
const breathing: Record<string, Move> = {
  cap: { rot: drive(sine(1.5, 3)) },
  earR: { rot: drive(sine(1.5, 1.5)) },
  "mouth.o": { scale: drive(swing(1.5, 1 - 1.5 / 6.5, 1 + 1.5 / 6.5)) },
};

const STANDING: Look = {
  legs: "stand",
  ears: "rabbit",
  arms: "rest",
  eyes: "open",
  mouths: ["smile"],
};
const ASLEEP: Look = {
  legs: "sit",
  ears: "rabbit",
  arms: "rest",
  eyes: "sleep",
  mouths: ["o"],
  cheeks: true,
  cap: true,
};
const SHRUG: Look = {
  legs: "stand",
  ears: "droop",
  arms: "shrug",
  eyes: "open",
  mouths: ["flat"],
  brows: true,
};

/** Standby: the picture comes in over 1.3 s, and at 2.3 to 3.5 s he looks pleased (Fire `standby`, a loop of 5.2 s). */
const standby = (): Act => {
  const gaze = (out: number, inside: number) =>
    drive(
      stepped(5200, (s) => (s > 2.3 && s < 3.5 ? inside : out), [2.3, 3.5]),
    );
  const when = (looking: boolean) =>
    drive(
      stepped(
        5200,
        (s) => ((s > 2.3 && s < 3.5) === looking ? 1 : 0),
        [2.3, 3.5],
      ),
    );
  // He is busy (ears at full jiggle) while there is snow on his screen, and calm for the clean picture between.
  const busy = stepped(
    5200,
    (s) => (s >= 1.68 && s < 3.9 ? 0.25 : 1),
    [1.68, 3.9],
  );
  // The picture comes in: snow all over, clearing from 1.3 to 1.7 s, clean until 3.9, flickering to 4.4, then thick again.
  const snow = stepped(
    5200,
    (p) => {
      if (p < 1.3) return 1;
      if (p < 1.7) return 1 - (p - 1.3) / 0.4;
      if (p < 3.9) return 0;
      if (p < 4.4) return Math.sin(p * 70) > 0 ? 0.85 : 0.25;
      return 1;
    },
    [1.3, 1.7, 3.9, 4.4, ...flips(3.9, 4.4, 70)],
  );
  return {
    snow: drive(snow),
    look: {
      legs: "stand",
      ears: "rabbit",
      arms: "tune",
      eyes: "open",
      gaze: [4, -8],
      mouths: ["tongue", "smile"],
      cheeks: true,
    },
    moves: {
      ...tuning(busy),
      pupils: { x: gaze(0, -4), y: gaze(0, 9) },
      "mouth.tongue": { alpha: when(false) },
      "mouth.smile": { alpha: when(true) },
      cheeks: { alpha: when(true) },
    },
  };
};

const noSignal = (): Act => ({
  // His screen flickers for the last 0.7 s of every 6.
  snow: drive(
    stepped(6000, (p) => (p > 5.3 ? (Math.sin(p * 60) > 0 ? 0.7 : 0.2) : 0), [
      5.3,
      ...flips(5.3, 6, 60),
    ]),
  ),
  look: { ...SHRUG, question: true },
  moves: {
    ...shrugging(),
    question: {
      y: drive(sine(3, 4)),
      scale: drive(swing(3, 1 - 0.05, 1 + 0.05)),
    },
  },
});

/** Technical difficulties (Fire `trouble`): kicking, X eyes, a wavy mouth, flailing arms, a bandage and smoke off his bent ear. */
const trouble = (): Act => {
  // Three puffs climb 90 units over 2.4 s, a third of a loop apart, growing from 12 to 30 across as they fade.
  const puff = (i: number): Move => {
    const at = (f: (ph: number) => number): Drive =>
      drive({ periodMs: 2400, keys: sawKeys(f, i / 3) });
    return {
      x: at((ph) => 10 * Math.sin(ph * 6)),
      y: at((ph) => -ph * 90),
      scale: at((ph) => (12 + ph * 18) / 12),
      alpha: at((ph) => 0.5 * (1 - ph)),
    };
  };
  return {
    // Static for the first 0.25 s of every 3.2, and a flash at 1.4 s.
    snow: drive(
      stepped(
        3200,
        (p) => (p < 0.25 ? 0.8 : p > 1.4 && p < 1.55 ? 0.5 : 0),
        [0.25, 1.4, 1.55],
      ),
    ),
    look: {
      legs: "kick",
      ears: "zig",
      arms: "flail",
      eyes: "x",
      mouths: ["wavy"],
      bandage: true,
      smoke: true,
    },
    moves: {
      // `kick` is 43 + 8 sin 5t degrees from straight down, which is the other way round to a turn clockwise.
      legR: { rot: drive(sine(5, -8)) },
      earL: { rot: drive(sine(5, 3)) },
      armL: { y: drive(sine(6, 8)) },
      armR: { y: drive(sine(6, -8)) },
      // The wave's height is `12 cos 8t`: drawn at 12, squeezed to flat and through.
      "mouth.wavy": { sy: drive(sine(8, 1, TAU / 4)) },
      smoke0: puff(0),
      smoke1: puff(1),
      smoke2: puff(2),
    },
  };
};

const ACTS: Readonly<Record<StanPose, () => Act>> = {
  idle: () => ({
    look: STANDING,
    moves: { ...swaying(2, 1.3), ...BLINK },
  }),
  busy: () => ({
    look: { ...STANDING, arms: "tune", gaze: [4, -8], mouths: ["tongue"] },
    moves: tuning(),
  }),
  pleased: () => ({
    look: { ...STANDING, eyes: "happy", cheeks: true },
    moves: swaying(2, 1.3),
  }),
  shrug: () => ({ look: SHRUG, moves: shrugging() }),
  cheer: () => {
    const k = sine(8, 6);
    return {
      look: { ...STANDING, arms: "cheer", eyes: "happy", cheeks: true },
      moves: {
        earL: { rot: drive(sine(8, 4)) },
        earR: { rot: drive(sine(8, -4)) },
        armL: { y: drive(k) },
        armR: { y: drive(k) },
      },
    };
  },
  dozing: () => ({ look: ASLEEP, moves: breathing }),
  standby,
  offAir: () => ({
    look: { ...ASLEEP, arms: "bear", bear: true },
    moves: breathing,
  }),
  noSignal,
  trouble,
};

/** Busy is busy with the aerial and Dozing is asleep: neither moves his mouth for a line (Fire `talks`). */
const talks = (pose: StanPose) => pose !== "busy" && pose !== "dozing";
const MOODS: readonly StanPose[] = [
  "idle",
  "busy",
  "pleased",
  "shrug",
  "cheer",
  "dozing",
];

/** The O of a line being said and the smile, trading every 0.1 s (Fire `FLAP_EVERY`, `hostState`). */
const flapping = (smiling: boolean) =>
  drive(stepped(200, (s) => (s < 0.1 === smiling ? 1 : 0), [0.1]));

/** What `pose` does; with `talking` (a new line is up) a mood's mouth flips between a smile and an O. */
export function actOf(pose: StanPose, talking = false): Act {
  const act = ACTS[pose]();
  if (!talking || !MOODS.includes(pose) || !talks(pose)) return act;
  return {
    look: { ...act.look, mouths: ["smile", "talk"] },
    moves: {
      ...act.moves,
      "mouth.smile": { alpha: flapping(true) },
      "mouth.talk": { alpha: flapping(false) },
    },
  };
}
