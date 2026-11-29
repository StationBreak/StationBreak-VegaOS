// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Long engine work written ONCE as a generator that yields between its steps, and driven either to the end in one go
// (`runSync`: the same code and the same result as plain code) or with a pause between steps (`runAsync`: for a caller on a
// thread that must stay responsive, where a monitor kills the app that does not answer for seconds). The engine keeps no
// clock, no timer and no platform: the pause, the clock and the liveness check are the caller's, injected, and all required
// where it matters (no default here). A step may not change anything a later step or another run reads (the engine's inputs
// are read-only values: a snapshot, a lineup, and a generator keeps its own state in its own frame), so pausing between steps
// changes no result; the same rule holds for a generator that delegates to another with `yield*`.
//
// The budget is measured from the start of `runAsync`, so what runs before it (a setup, a planner not yet written as steps)
// is not bounded, and the longest slice is the longest single step: the budget cannot cut a step short.

/**
 * A unit of long work: yields after each step, returns its result. What it yields is a short fixed LABEL naming the loop
 * that just ran (lower-case words and dashes, no data), which a `StepObserver` reads; a step that yields nothing is `step`.
 */
export type Steps<T> = Generator<unknown, T>;

/** The caller's pause: lets timers and input run before the work goes on. */
export type YieldNow = () => Promise<void>;

/**
 * How long work may run before the driver pauses (ms): about half a frame, so what waits for the thread (a key press, a
 * timer, the platform's ping) waits for one slice and not for the whole run.
 */
export const YIELD_BUDGET_MS = 8;

/**
 * The most steps run between two pauses, whatever the clock says: a clock that does not move (frozen, wrongly injected)
 * makes the work pause every this many steps, so it fails safe and not open.
 */
export const MAX_STEPS_BETWEEN_PAUSES = 64;

/** Told about each step of one run: its label and how long it ran (ms, by the pacing clock), and when the run ends. */
export interface StepObserver {
  step(label: string, ms: number): void;
  end(): void;
}

/** How `runAsync` paces work: everything but the budget, the liveness check and the observer is required. */
export interface StepOptions {
  /** Called when the budget is spent (or `MAX_STEPS_BETWEEN_PAUSES` steps ran): lets the thread answer. */
  readonly pause: YieldNow;
  /** A monotonic clock in ms, dedicated to pacing (never a domain clock). */
  readonly now: () => number;
  /** The time spent before a pause; `YIELD_BUDGET_MS` when omitted. */
  readonly budgetMs?: number;
  /** False once the work is no longer wanted: it is then closed and `StepsCancelled` thrown. */
  readonly isLive?: () => boolean;
  /**
   * Debug evidence of which step is long: made once per `runAsync`, told every step and the end. Evidence only (what it does
   * or throws changes nothing); absent, the clock is read no more often than for the budget.
   */
  readonly observe?: () => StepObserver;
}

/** Thrown by `runAsync` when `isLive` says the work is no longer wanted; the generator has been closed. */
export class StepsCancelled extends Error {
  constructor() {
    super("The work was given up.");
    // A subclass of Error keeps its prototype only when set (a transpiled class does not); the name survives a copy.
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = "StepsCancelled";
  }
}

/** Whether `e` is a `StepsCancelled`: by class, or by name for one that crossed a realm or a copy. */
export function isStepsCancelled(e: unknown): boolean {
  return (
    e instanceof StepsCancelled ||
    (e instanceof Error && e.name === "StepsCancelled")
  );
}

/** Drives `steps` to the end without pausing: the same work as plain code. */
export function runSync<T>(steps: Steps<T>): T {
  for (;;) {
    const next = steps.next();
    if (next.done === true) return next.value;
  }
}

/**
 * Drives `steps` and awaits `options.pause` whenever `budgetMs` has been spent since the last pause, or
 * `MAX_STEPS_BETWEEN_PAUSES` steps have run (never before the first step is done, and never when the work ends first).
 * When `isLive` turns false `StepsCancelled` is thrown. However it ends (done, cancelled, or an error from the steps, the
 * pause, the clock or the liveness check) the generator is closed (`return()`), so its `finally` blocks run: cleanup in a
 * generator must not throw and must not yield.
 */
export async function runAsync<T>(
  steps: Steps<T>,
  options: StepOptions,
): Promise<T> {
  const budget = options.budgetMs ?? YIELD_BUDGET_MS;
  const observer = observerOf(options);
  try {
    let since = options.now();
    let ran = 0;
    for (;;) {
      if (options.isLive !== undefined && !options.isLive()) {
        throw new StepsCancelled();
      }
      const began = observer === null ? 0 : options.now();
      const next = steps.next();
      if (observer !== null) {
        const label = next.done === true ? "end" : labelOf(next.value);
        try {
          observer.step(label, options.now() - began);
        } catch {
          // Evidence only.
        }
      }
      if (next.done === true) return next.value;
      ran += 1;
      if (ran >= MAX_STEPS_BETWEEN_PAUSES || options.now() - since >= budget) {
        await options.pause();
        since = options.now();
        ran = 0;
      }
    }
  } finally {
    if (observer !== null) {
      try {
        observer.end();
      } catch {
        // Evidence only.
      }
    }
    // Closing a finished generator does nothing. Widened to unknown so no result of the right type has to be made up.
    const closing: Generator<unknown, unknown> = steps;
    closing.return(undefined);
  }
}

function labelOf(value: unknown): string {
  return typeof value === "string" && value !== "" ? value : "step";
}

// The run's observer, or null; one that cannot be made is no observer (evidence only).
function observerOf(options: StepOptions): StepObserver | null {
  if (options.observe === undefined) return null;
  try {
    return options.observe();
  } catch {
    return null;
  }
}
