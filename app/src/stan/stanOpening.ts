// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Stan's opening, the launch screen (Fire `StanScenes.kt` `opening`, `StanOpening.kt`, `StanOpeningTiming.kt`, v1.0.0): the numbers of its loop as functions of
// `p`, the seconds into a 6.4 s loop, and when the screen hands over to the app. No React or react-native imports.

/** The loop, and the second at which its picture has faded out for good (Fire `StanScene.Opening`: 6.4, `runSeconds` 6.2). */
export const OPENING_LOOP_S = 6.4;
export const OPENING_END_S = 6.2;
/** When the picture starts to fade out, for an app that is late. */
export const OPENING_FADE_FROM_S = 5.6;
/** When the last of the title (the tagline) is fully in: the name is in. */
export const OPENING_TITLE_IN_S = 2.6;
/** With reduced motion: the still frame, then on as soon as the app is ready. */
export const OPENING_REDUCED_DWELL_S = 1;
/** How long it fades out over the next screen once it has handed over (none with reduced motion). */
export const OPENING_DISSOLVE_MS = 300;

const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** Fire `ramp`: 0 up to `a`, 1 from `b`, a straight line between. */
export const ramp = (t: number, a: number, b: number) =>
  clamp((t - a) / (b - a));
/** Fire `overshoot` (the study's `back`): ease out, past 1 on the way. */
const overshoot = (x: number) => {
  const c = 1.70158;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};

/** How far his legs have grown: 0 asleep, 64 standing, a little over as he springs up (Fire `h`). */
export const legsAt = (p: number) =>
  64 * Math.max(0, overshoot(ramp(p, 1, 1.5)));

/** The name, as Fire's `StanTitle`: each piece's opacity (before the fade) and how far below its place the name is, in stage units. */
export const titleAt = (p: number) => {
  const station = ramp(p, 1.4, 1.8);
  return {
    station,
    break: ramp(p, 1.6, 2),
    tagline: ramp(p, 2.2, OPENING_TITLE_IN_S),
    offsetY: 18 * (1 - station),
  };
};

/** How much of the picture is left (Fire `StanFrame.fade`): all of it until 5.6 s, none from 6.2 s. */
export const fadeAt = (p: number) =>
  1 - ramp(p, OPENING_FADE_FROM_S, OPENING_END_S);

/** The seconds at which a ready app leaves: the moment the name is fully in. With reduced motion, the still frame's short dwell. */
export const openingDwellSeconds = (reducedMotion: boolean): number =>
  reducedMotion
    ? OPENING_REDUCED_DWELL_S
    : Math.min(OPENING_TITLE_IN_S, OPENING_END_S);

export const openingDissolveMs = (reducedMotion: boolean): number =>
  reducedMotion ? 0 : OPENING_DISSOLVE_MS;

/**
 * How many seconds are left before the opening hands over, or null while it must keep playing: null while the app is not ready (a key does not change
 * that: there is nowhere to go yet); once it is, what is left of the dwell, 0 when it has passed (a late app leaves at once), and 0 straight away on a key.
 */
export function openingRemainingSeconds(
  elapsedSeconds: number,
  appReady: boolean,
  reducedMotion: boolean,
  skipped: boolean,
): number | null {
  if (!appReady) return null;
  if (skipped) return 0;
  return Math.max(0, openingDwellSeconds(reducedMotion) - elapsedSeconds);
}
