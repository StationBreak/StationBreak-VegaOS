// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  SLATE_HOLD_MS,
  STAND_IN_ATTEMPTS,
  STAND_IN_THRESHOLD_MS,
} from "./liveTimings";
import type { StandInPiece } from "./standIns";

// The decisions of the Fire's dead-item handling (`DeadItems.kt` at v1.0.0, `Sitting.driftMs`). No React, no timers of
// its own: the screen shows the slate, plays the pieces and keeps the clock; this says what to do next.

export type DeadOutcome = "none" | "moveOn" | "fillIn" | "cancelled";

/**
 * What follows a programme that cannot play, once `remainingMs` of its block was left when it died (taken before the
 * slate, as `deadItem` does): nothing when none was left (no slate, no wait); else after the slate's `SLATE_HOLD_MS`,
 * a move on to the next show when at most `STAND_IN_THRESHOLD_MS` was left, else stand-ins. `cancelled` when
 * `isCancelled()` is true once the wait is over (a channel change, sign-out).
 */
export async function afterDeadItem(
  remainingMs: number,
  sleep: (ms: number) => Promise<void>,
  isCancelled: () => boolean,
): Promise<DeadOutcome> {
  if (remainingMs <= 0) return "none";
  await sleep(SLATE_HOLD_MS);
  if (isCancelled()) return "cancelled";
  return remainingMs <= STAND_IN_THRESHOLD_MS ? "moveOn" : "fillIn";
}

/** The sitting's drift after a move on: ahead of the clock by the rest of the dead block, never less than before. */
export function driftAfterMoveOn(
  driftMs: number,
  blockEndMs: number,
  nowMs: number,
): number {
  return Math.max(driftMs, blockEndMs - nowMs);
}

/**
 * Whether the drift goes back to the clock (Fire `followFrom`): nothing is on at the drifted time (`onAirStartMs` null),
 * or the block found starts at or after the end of the schedule built ahead (`limitMs`, the `builtUntilMs` of the last
 * anchor at no drift).
 */
export function driftClears(
  driftMs: number,
  onAirStartMs: number | null,
  limitMs: number,
): boolean {
  return onAirStartMs === null || (driftMs > 0 && onAirStartMs >= limitMs);
}

/** The fill-in's failures so far: the ids kept out of the next pick (the dead item first) and how many pieces failed. */
export interface FillInState {
  readonly exclude: ReadonlySet<string>;
  readonly failures: number;
}

export function startFillIn(deadItemId: string): FillInState {
  return { exclude: new Set([deadItemId]), failures: 0 };
}

/** A piece that failed or ended early while live goes into the exclude set and counts (Fire `fillIn`). */
export function pieceFailed(state: FillInState, itemId: string): FillInState {
  return {
    exclude: new Set(state.exclude).add(itemId),
    failures: state.failures + 1,
  };
}

export type FillInStep =
  | { readonly kind: "end" }
  | { readonly kind: "ident" }
  | {
      readonly kind: "play";
      readonly piece: StandInPiece;
      /** Where in the piece's media the clock puts the join. */
      readonly positionMs: number;
    };

/**
 * The next step of a fill-in at `atMs` (the sitting's time): the block is over (`end`); too many failures, or no piece
 * covers `atMs` (`ident`, held until the block ends); else the piece covering it, joined at its position.
 */
export function nextFillIn(
  state: FillInState,
  pieces: readonly StandInPiece[],
  atMs: number,
  blockEndMs: number,
): FillInStep {
  if (state.failures >= STAND_IN_ATTEMPTS) return { kind: "ident" };
  if (atMs >= blockEndMs) return { kind: "end" };
  const piece = pieces.find((p) => atMs >= p.startMs && atMs < p.endMs);
  return piece === undefined
    ? { kind: "ident" }
    : { kind: "play", piece, positionMs: atMs - piece.startMs };
}
