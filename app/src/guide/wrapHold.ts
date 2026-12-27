// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The pace of a wrap (Fire `WrapHold`, #430): a press goes round the end of the rows at once, but a held key's repeats
// stop at the end first, counted from the first repeat that met it, so a long hold shows the last row before it goes
// round rather than flying past. Steps that do not wrap are not paced.

import { FLIP_REPEAT_DELAY_MS } from "../live/liveTimings";

export class WrapHold {
  // When a repeat first met the end; null when none is waiting there.
  private reachedEndAtMs: number | null = null;

  /** Whether the step at `atMs` may go ahead; `wraps` says it goes round the end. */
  allows(wraps: boolean, repeat: boolean, atMs: number): boolean {
    const since = this.reachedEndAtMs;
    const waiting = wraps && repeat;
    const allowed =
      !waiting || (since !== null && atMs - since >= FLIP_REPEAT_DELAY_MS);
    this.reachedEndAtMs = waiting && !allowed ? (since ?? atMs) : null;
    return allowed;
  }
}
