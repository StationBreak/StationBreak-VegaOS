import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import { stepChannel, type FlipDirection } from "./onAir";

export interface Timers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/**
 * Channel flipping with a settle: every press moves the channel shown at once, and the player is retuned only when no
 * press has come for `delayMs`, so a run of presses tunes once, on the last channel. No React or Vega imports.
 */
export class FlipSettler {
  private pending: number | null = null;

  private handle: unknown = null;

  constructor(
    private readonly timers: Timers,
    private readonly delayMs: number,
    private readonly onSettle: (channel: number) => void,
  ) {}

  /**
   * One press from `tuned` (the channel playing), or from the channel a press already moved to. Returns the channel to
   * show, or null when there is no channel to flip to.
   */
  press(
    days: readonly ChannelDay[],
    tuned: number,
    direction: FlipDirection,
  ): number | null {
    const next = stepChannel(days, this.pending ?? tuned, direction);
    if (next === null) return null;
    this.pending = next;
    this.clearTimer();
    this.handle = this.timers.set(() => {
      this.handle = null;
      const settled = this.pending;
      this.pending = null;
      if (settled !== null) this.onSettle(settled);
    }, this.delayMs);
    return next;
  }

  /** Drops a flip that has not settled (a tune from elsewhere, the screen leaving). */
  cancel(): void {
    this.pending = null;
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.handle !== null) {
      this.timers.clear(this.handle);
      this.handle = null;
    }
  }
}
