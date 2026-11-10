// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `Epochs.kt`: epoch arithmetic exactly as docs/rules-format.md ("Timing") defines it. Times are
 * milliseconds since 1970-01-01T00:00:00Z, every value is a `bigint` (a Kotlin `Long`), and every division rounds
 * toward negative infinity, so it is right for times before 1970 and for every offset and epoch length.
 */

import { floorDiv, floorMod } from "../primitives/epochs";
import { epochSeed } from "../primitives/seeds";
import { epochMs, graceMs, gridMs, offsetMs, startMs } from "../model/schedule";
import type { SchedulerSettings } from "../model/schedule";

/** The epoch number `n` that contains [t]: `floor((t + offsetMs - startMs) / epochMs)`. */
export function epochNumber(settings: SchedulerSettings, t: bigint): bigint {
  return floorDiv(
    t + offsetMs(settings) - startMs(settings),
    epochMs(settings),
  );
}

/** When epoch [n] starts: `n * epochMs + startMs - offsetMs`, in milliseconds since the Unix epoch. */
export function epochStart(settings: SchedulerSettings, n: bigint): bigint {
  return n * epochMs(settings) + startMs(settings) - offsetMs(settings);
}

/**
 * The pool cut-off of epoch [n]: `epochStart(n) - graceMs`. An item added before it is old enough to air in epoch `n`,
 * one deleted before it is gone. The one place this subtraction is written.
 */
export function cutoff(settings: SchedulerSettings, n: bigint): bigint {
  return epochStart(settings, n) - graceMs(settings);
}

/**
 * The seed of epoch [n]: `splitmix64(seed + n * 0x9E3779B97F4A7C15)`, wrapping modulo 2^64. [n] is a signed 64-bit
 * number reinterpreted as unsigned (two's complement) before the multiplication, so a negative `n` is well defined.
 */
export function seedN(seed: bigint, n: bigint): bigint {
  return epochSeed(seed, n);
}

/**
 * True when [t] is a grid mark of the channel's own clock: `floorMod(t + offsetMs, gridMs) == 0`. Every epoch start is
 * a grid mark, because the start is on the grid and the epoch length is a whole number of hours.
 */
export function isGridMark(settings: SchedulerSettings, t: bigint): boolean {
  return floorMod(t + offsetMs(settings), gridMs(settings)) === 0n;
}
