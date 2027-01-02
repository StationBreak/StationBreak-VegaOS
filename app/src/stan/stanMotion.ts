// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { StanMood } from "./stanCues";

// How Stan moves, as data: the Fire app's scenes (`StanScenes.kt`, `StanMoods.kt`, v1.0.0) are functions of a clock; here each movement is a
// function of one looping value `v` (0 to 1 over its period), sampled into keyframes so `Animated` can run it on the native driver: no
// JavaScript per frame. No React or react-native imports.

/** A station card's scene (Fire `StanScene`: Standby, OffAir, NoSignal, Trouble). */
export type CardScene = "standby" | "offAir" | "noSignal" | "trouble";

/** Everything Fire's `StanScene` has: the cards' scenes and the opening (the launch screen, `stanOpening.ts`). */
export type StanScene = CardScene | "opening";

/** Where Stan stands on the slates, in the 1920 x 1080 stage (Fire `SLATE_X`, `SLATE_SCALE`, and each scene's `y`) and how far he is turned. */
export const SLATE = { x: 560, scale: 1.72 } as const;
export const SCENE_REST: Readonly<
  Record<CardScene, { readonly y: number; readonly rotDeg: number }>
> = {
  standby: { y: 580, rotDeg: 0 },
  offAir: { y: 606, rotDeg: 4 },
  noSignal: { y: 580, rotDeg: 0 },
  trouble: { y: 580, rotDeg: -7 },
};

/** Fire's reduced-motion frame: every scene is drawn at t = 3 s. */
export const STILL_SECONDS = 3;

/** Keyframes for `Animated.Value.interpolate`. */
export interface Keys {
  readonly inputRange: number[];
  readonly outputRange: number[];
}

const STEPS = 24;

/** `f(v)` for v in 0..1, sampled at STEPS + 1 points; each of `breaks` adds the pair either side of a jump (a sawtooth's wrap, a step). */
export function keys(
  f: (v: number) => number,
  breaks: readonly number[] = [],
): Keys {
  const at = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);
  for (const b of breaks) {
    if (b > 0 && b < 1) at.push(b - BREAK_GAP, b);
  }
  const inputRange = [...new Set(at)].sort((a, b) => a - b);
  return { inputRange, outputRange: inputRange.map(f) };
}
const BREAK_GAP = 1e-3;
const TAU = 2 * Math.PI;

/**
 * `f(seconds)` over a loop of `seconds`, for a movement that is not a sine: a ramp, an overshoot. Sampled every 1/32 s and at each of `corners` (seconds), where a
 * ramp starts or ends, so the keyframes' straight lines meet Fire's ramps exactly.
 */
export function sampled(
  f: (s: number) => number,
  seconds: number,
  corners: readonly number[] = [],
): Keys {
  const at = new Set<number>([0, 1]);
  for (let i = 1; i < seconds * 32; i++) at.add(i / (seconds * 32));
  for (const c of corners) if (c > 0 && c < seconds) at.add(c / seconds);
  const inputRange = [...at].sort((a, b) => a - b);
  return { inputRange, outputRange: inputRange.map((v) => f(v * seconds)) };
}

/** `lo` to `hi` and back once, as a sine that starts at the middle going up: Fire's `mid + amp * sin(w t + phase)`. `phase` is in turns. */
export const sineKeys = (lo: number, hi: number, phase = 0): Keys =>
  keys((v) => (lo + hi) / 2 + ((hi - lo) / 2) * Math.sin(TAU * (v + phase)));

/**
 * `f(ph)` where `ph` climbs 0 to 1 and starts again, and this one starts `offset` of the way round: Fire's `((t / T) + i / 3) % 1`.
 * Three Zs or three puffs share one loop and differ only by `offset`.
 */
export const sawKeys = (f: (ph: number) => number, offset = 0): Keys => {
  const wrap = offset > 0 ? 1 - offset : undefined;
  return keys(
    (v) => f(wrap !== undefined && v >= wrap ? v + offset - 1 : v + offset),
    wrap === undefined ? [] : [wrap],
  );
};

/** Where a loop of `periodMs` is after `atMs` of running: by default Fire's still frame, t = 3 s. */
export const stillValue = (
  periodMs: number,
  atMs = STILL_SECONDS * 1000,
): number => (atMs % periodMs) / periodMs;

/** Fire's frames are seconds; a loop's period for a sine of `rate` radians a second. */
export const periodOf = (rate: number): number =>
  Math.round((TAU / rate) * 1000);

// Each scene's loops, from `StanScenes.kt` (stage units; Fire's `y` is down).
export const STANDBY_BOB = { periodMs: periodOf(3), amp: 2.5 } as const; // y = 580 + 2.5 sin 3t
export const NO_SIGNAL_BOB = { periodMs: periodOf(2.2), amp: 2 } as const; // y = 580 + 2 sin 2.2t
/** Breathing, b = sin 1.5t: he is `1 + .014 b` tall and lifted `.014 b * 230` so he stays on his shadow. */
export const SLEEP = {
  periodMs: periodOf(1.5),
  squash: 0.014,
  lift: 230,
} as const;
/** The wobble: x = 560 + 1.5 sin 23t, turned -7 + 2.5 sin 5t. */
export const TROUBLE_SHAKE = { periodMs: periodOf(23), amp: 1.5 } as const;
export const TROUBLE_TURN = { periodMs: periodOf(5), amp: 2.5 } as const;

/** Three Zs drift up off him over 3.6 s, a third of a loop apart; in Stan's units, size 34 to 84, opaque in the middle of the climb. */
export const SLEEP_ZS = { periodMs: 3600, count: 3 } as const;
export const zAt = (ph: number) => ({
  dx: ph * 110,
  dy: -ph * 150,
  size: 34 + ph * 50,
  alpha: Math.sin(Math.PI * ph),
});
export const Z_START = { x: 112, y: -112, maxSize: 84 } as const;

/** The sleeper's crescent moon (Fire `StanCrescent(1640, 200, 70, 1668, 176, 62)`): the first circle less the second, in stage units. */
export const MOON = {
  x: 1640,
  y: 200,
  r: 70,
  path: "M1705.13 225.65A70 70 0 1 1 1624.61 131.71A62 62 0 0 0 1705.13 225.65Z",
} as const;
export const STARS: readonly (readonly [number, number, number])[] = [
  [1420, 150, 14],
  [1790, 330, 10],
  [1180, 230, 9],
  [300, 180, 11],
  [880, 130, 8],
];
export const TWINKLE = { periodMs: periodOf(1.7) } as const; // alpha = .55 + .45 sin(1.7 t + 2.1 i)
export const twinklePhase = (i: number) => (2.1 * i) / TAU;

/** Trouble's sparks (Stan's units: x, y, radius): each pulses as `sin(4 t + 1.7 i)`, size by .85 + .3 k, alpha by .6 + .4 k. */
export const SPARKS: readonly (readonly [number, number, number])[] = [
  [-196, -150, 22],
  [196, -110, 16],
  [150, -208, 12],
  [-150, 120, 12],
];
export const SPARK = { periodMs: periodOf(4) } as const;
export const sparkPhase = (i: number) => (1.7 * i) / TAU;

/** A four-point star as an SVG path: `r` to each tip, pinched to 28% between (Fire `starD`). */
export function starPath(x: number, y: number, r: number): string {
  const q = r * 0.28;
  const p = [
    [x, y - r],
    [x + q, y - q],
    [x + r, y],
    [x + q, y + q],
    [x, y + r],
    [x - q, y + q],
    [x - r, y],
    [x - q, y - q],
  ];
  return `M${p.map(([a, b]) => `${a} ${b}`).join(" L")} Z`;
}

/** The standby counter: seven blocks, one more lit every 0.45 s up to seven, held for three beats, then dark (Fire `min(7, floor(t / .45) % 10)`). */
export const BLOCKS = { count: 7, beatMs: 450, cycle: 10 } as const;
export const blocksLit = (beat: number): number =>
  Math.min(BLOCKS.count, beat % BLOCKS.cycle);

/** The host's bob in Stan's units (Fire `bob`): each mood's period and `y(v)`, `v` being 0..1 over the period. Pleased's one-off hop is `HOP`. */
export interface HostBob {
  readonly periodMs: number;
  readonly y: (v: number) => number;
}
const sine = (amp: number, rate: number): HostBob => ({
  periodMs: periodOf(rate),
  y: (v) => amp * Math.sin(TAU * v),
});
const SIT_DROP = 16;
export const HOST_BOB: Readonly<Record<StanMood, HostBob>> = {
  idle: sine(2, 2),
  busy: sine(2.5, 3),
  pleased: sine(2, 2),
  shrug: sine(2, 2.2),
  cheer: {
    periodMs: periodOf(5) / 2,
    y: (v) => -10 * Math.abs(Math.sin(Math.PI * v)),
  },
  // Sitting 16 lower than he stands, and lifted as he breathes in so he stays on his shadow (off-air's lift, in his units).
  dozing: {
    periodMs: SLEEP.periodMs,
    y: (v) =>
      SIT_DROP -
      ((SLEEP.squash * SLEEP.lift) / SLATE.scale) * Math.sin(TAU * v),
  },
};
/** Pleased: one hop, -14 sin(10.5 t) for the first 0.3 s, then still. */
export const HOP = { totalMs: 600, height: 14, rate: 10.5 } as const;
export const hopAt = (v: number): number => {
  const t = (v * HOP.totalMs) / 1000;
  return t < Math.PI / HOP.rate ? -HOP.height * Math.sin(t * HOP.rate) : 0;
};

/** A new mood fades in over 200 ms as the old one fades out (Fire `FADE_MILLIS`). */
export const FADE = { ms: 200 } as const;

/** A new line has his mouth flip every 0.1 s for 1.2 s (Fire `TALK_MILLIS`, `FLAP_EVERY`). */
export const TALK = { ms: 1200 } as const;

/** The bubble pops in from 90% over 160 ms. */
export const POP = { from: 0.9, ms: 160 } as const;
