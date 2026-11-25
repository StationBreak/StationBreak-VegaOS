// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Did a start or a seek land where it was asked to? A port of the Fire app's SeekCheck (core/playback SeekCheck.kt, ADR-0016
// §4): the error is |actual - requested| and it landed when that is within the tolerance (inclusive), 2 s by default. It only
// judges; here the controller traces the verdict and acts on nothing. Pure: no React or Vega imports.

/** The default tolerance: 2 s either way. */
export const SEEK_TOLERANCE_MS = 2000;

export type SeekVerdict = {
  readonly kind: "landed" | "missed";
  /** How far the player is from where it was asked to be, in whole milliseconds, never negative. */
  readonly errorMs: number;
};

export function checkSeek(
  requestedMs: number,
  actualMs: number,
  toleranceMs: number = SEEK_TOLERANCE_MS,
): SeekVerdict {
  const errorMs = Math.round(Math.abs(actualMs - requestedMs));
  return { kind: errorMs <= toleranceMs ? "landed" : "missed", errorMs };
}
