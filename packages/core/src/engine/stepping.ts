// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Long engine work written ONCE as a generator that yields between its steps, and driven either to the end in one go
// (`runSync`: the same code and the same result as plain code) or with a pause between steps (`runAsync`: for a caller on a
// thread that must stay responsive, where a monitor kills the app that does not answer for seconds). The engine keeps no
// clock, no timer and no platform: the pause, the clock and the liveness check are the caller's, injected. A step may not
// change anything a later step or another run reads (the engine's inputs are read-only values: a snapshot, a lineup), so
// pausing between steps changes no result.

/** A unit of long work: yields after each step, returns its result. */
export type Steps<T> = Generator<void, T>;

/** The caller's pause: lets timers and input run before the work goes on. */
export type YieldNow = () => Promise<void>;

/**
 * How long work may run before the driver pauses (ms): about half a frame, so what waits for the thread (a key press, a
 * timer, the platform's ping) waits for one slice and not for the whole run.
 */
export const YIELD_BUDGET_MS = 8;

/** Thrown by `runAsync` when `isLive` says the work is no longer wanted; the generator has been closed. */
export class StepsCancelled extends Error {
  constructor() {
    super("The work was given up.");
    this.name = "StepsCancelled";
  }
}

/** Drives `steps` to the end without pausing: the same work as plain code. */
export function runSync<T>(steps: Steps<T>): T {
  for (;;) {
    const next = steps.next();
    if (next.done === true) return next.value;
  }
}

export interface Pacing {
  /** A monotonic clock in ms. */
  readonly now: () => number;
  /** The time spent before a pause; `YIELD_BUDGET_MS` when omitted. */
  readonly budgetMs?: number;
  /** False once the work is no longer wanted: it is then closed and `StepsCancelled` thrown, after at most one more step. */
  readonly isLive?: () => boolean;
}

/**
 * Drives `steps` and awaits `pause` whenever `budgetMs` has been spent since the last pause (never before the first step is
 * done, and never when the work ends first). When `isLive` turns false the generator is closed (`return()`) and
 * `StepsCancelled` is thrown. Whatever the generator throws rejects.
 */
export async function runAsync<T>(
  steps: Steps<T>,
  pause: YieldNow,
  pacing: Pacing,
): Promise<T> {
  const budget = pacing.budgetMs ?? YIELD_BUDGET_MS;
  let since = pacing.now();
  for (;;) {
    if (pacing.isLive !== undefined && !pacing.isLive()) {
      steps.return(undefined as never);
      throw new StepsCancelled();
    }
    const next = steps.next();
    if (next.done === true) return next.value;
    if (pacing.now() - since >= budget) {
      await pause();
      since = pacing.now();
    }
  }
}
