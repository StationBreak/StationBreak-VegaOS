// The clock the pauses in long work are paced by (core engine/stepping.ts): monotonic where the runtime has one, and never the
// domain's own clock (`PlanArgs.clock` times the plan for the reports and is injected by tests). No React or Vega imports.

/** Milliseconds from a monotonic clock where there is one (`performance.now`), else from the wall clock. */
export function pacingNow(): number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}
