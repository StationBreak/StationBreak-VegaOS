import type { ChannelDay } from "@stationbreak/core";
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

  /** Whether the flip key is down (a press with a time was made and its release has not come). */
  private keyDown = false;

  /** When the key was last down or repeated, for the commit after its release. */
  private lastDownAt = 0;

  /** Whether a flip is pending: the viewer has moved the channel shown and it is not tuned yet (they are choosing). */
  get choosing(): boolean {
    return this.pending !== null;
  }

  constructor(
    private readonly timers: Timers,
    private readonly delayMs: number,
    private readonly onSettle: (channel: number) => void,
    /** How long a key still down waits for its release (and every repeat) before the channel is tuned anyway. */
    private readonly fallbackMs: number = delayMs * 2,
  ) {}

  /**
   * One press from `tuned` (the channel playing), or from the channel a press already moved to. Returns the channel to
   * show, or null when there is no channel to flip to. `downAt` (ms on the caller's clock) says the key is DOWN: the
   * channel is then not tuned while it stays down, only by `release`, or by the fallback if no release comes. Without it
   * the press is a lone one and tunes after the settle.
   */
  press(
    days: readonly ChannelDay[],
    tuned: number,
    direction: FlipDirection,
    downAt?: number,
  ): number | null {
    const next = stepChannel(days, this.pending ?? tuned, direction);
    if (next === null) return null;
    this.pending = next;
    if (downAt !== undefined) {
      this.keyDown = true;
      this.lastDownAt = downAt;
    }
    this.start(downAt === undefined ? this.delayMs : this.fallbackMs);
    return next;
  }

  /** A repeat of the key that did not step: the key is still down, so the fallback starts again from now. */
  hold(at: number): void {
    this.keyDown = true;
    this.lastDownAt = at;
    if (this.pending !== null) this.start(this.fallbackMs);
  }

  /**
   * The key came up at `at`: the channel is tuned at the later of the key's last down or repeat plus the settle, and now
   * (a tap tunes at its press plus the settle, as a lone press always did; a key held past that tunes at once).
   */
  release(at: number): void {
    if (!this.keyDown) return;
    this.keyDown = false;
    if (this.pending !== null) {
      this.start(Math.max(0, this.lastDownAt + this.delayMs - at));
    }
  }

  /** Drops a flip that has not settled (a tune from elsewhere, the screen leaving). */
  cancel(): void {
    this.pending = null;
    // A key still down belongs to the dropped flip: its release must not hurry a later press's tune.
    this.keyDown = false;
    this.clearTimer();
  }

  private start(waitMs: number): void {
    this.clearTimer();
    this.handle = this.timers.set(() => {
      this.handle = null;
      const settled = this.pending;
      this.pending = null;
      if (settled !== null) this.onSettle(settled);
    }, waitMs);
  }

  private clearTimer(): void {
    if (this.handle !== null) {
      this.timers.clear(this.handle);
      this.handle = null;
    }
  }
}
