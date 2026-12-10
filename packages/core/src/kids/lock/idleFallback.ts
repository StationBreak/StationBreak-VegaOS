// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// THE IDLE FALLBACK (reference `KidsIdleFallback`, KidsIdleFallback.kt at 85d18d87, #1060; free): a TV left with Family Mode off and a PIN set goes
// back to it once nobody has pressed a key for two hours, at the cap last chosen. Turning the lock on needs no PIN, so this only ever narrows what the
// TV shows. Any key press restarts the wait, and so does the mode being turned off. Nothing is kept on disk: a run that ends starts its wait over.
//
// The host calls `touch` for every key press and `recheck` when the app comes back to the foreground (a timer does not count the time the TV slept).
//
// The clocks (ONE DIFFERENCE FROM THE REFERENCE, docs/design/kids-lock-pin-storage.md sections 4 and 10): the reference reads only a monotonic clock that
// sleep does not stop. `performance.now()` is not known to survive sleep on the stick, so the idle time is the LARGER of the monotonic and the wall-clock
// time since the last key. A wall clock set forward can only make the mode come on early, which narrows; one set back is ignored. A monotonic reading
// that went back, or is not a number, counts as activity as in the reference (a restart is someone being there), and then only the wall clock is read.

import type { KidsLock } from "./pinKidsLock";

/** Two hours, the reference's `DEFAULT_TIMEOUT`. */
export const IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000;

export interface IdleClock {
  /** Milliseconds on a clock that only goes forward within a run (`performance.now()`). May be NaN where there is none. */
  monotonicMs(): number;
  /** Epoch milliseconds (`Date.now()`). */
  wallMs(): number;
}

export interface IdleTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const GLOBAL_TIMERS: IdleTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class KidsIdleFallback {
  private lastMono: number;
  private lastWall: number;
  private timer: unknown = null;
  private enabling = false;
  // Set by the stop function: nothing armed, and no retry, after it (an enable still in flight must not leave a timer behind).
  private stopped = false;

  constructor(
    private readonly lock: KidsLock,
    private readonly clock: IdleClock,
    private readonly timeoutMs: number = IDLE_TIMEOUT_MS,
    private readonly timers: IdleTimers = GLOBAL_TIMERS,
  ) {
    this.lastMono = clock.monotonicMs();
    this.lastWall = clock.wallMs();
  }

  /** Someone is there: the wait starts over. Cheap, and safe to call on every key press. */
  touch(): void {
    this.lastMono = this.clock.monotonicMs();
    this.lastWall = this.clock.wallMs();
  }

  /** Looks at the time again now, for when the app was asleep. */
  recheck(): void {
    this.arm();
  }

  /** Starts watching the lock; returns the way to stop. Waits whenever the mode is off with a PIN set. */
  start(): () => void {
    this.stopped = false;
    let waiting = this.waits();
    if (waiting) this.touch();
    this.arm();
    const stop = this.lock.subscribe(() => {
      const now = this.waits();
      // The mode having just been turned off is someone being there: the wait starts from then.
      if (now && !waiting) this.touch();
      waiting = now;
      this.arm();
    });
    return () => {
      this.stopped = true;
      stop();
      this.disarm();
    };
  }

  // The lock as last published: unknown is the narrowest lock, already on, so there is nothing to wait for.
  private waits(): boolean {
    const status = this.lock.status();
    return (
      status.kind === "known" &&
      status.state.enabled === false &&
      status.state.pinSet === true
    );
  }

  private idleMs(): number {
    const wall = this.clock.wallMs() - this.lastWall;
    const wallIdle = Number.isFinite(wall) ? Math.max(0, wall) : 0;
    const mono = this.clock.monotonicMs();
    if (!Number.isFinite(mono)) return wallIdle;
    if (mono < this.lastMono) {
      // The reading went back (a restart): someone was there.
      this.touch();
      return 0;
    }
    return Math.max(mono - this.lastMono, wallIdle);
  }

  private disarm(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
  }

  private arm(): void {
    this.disarm();
    if (this.stopped) return;
    if (!this.waits()) return;
    const left = this.timeoutMs - this.idleMs();
    if (left > 0) {
      this.timer = this.timers.set(() => this.arm(), left);
      return;
    }
    if (this.enabling) return;
    this.enabling = true;
    // A refusal or a failed save leaves the mode off: the wait starts over, so it is tried again after another timeout (success arrives as a change
    // of the lock, which stops the wait).
    const failed = () => {
      this.enabling = false;
      this.touch();
      this.arm();
    };
    this.lock.enable().then((on) => {
      this.enabling = false;
      if (!on) failed();
    }, failed);
  }
}
