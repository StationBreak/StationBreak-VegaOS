import type { StepObserver } from "@stationbreak/core";
import { trace } from "../debugTrace";

// Debug builds only (plan.ts passes it only when __DEV__): which step of a paced run is long, for the stick's thread
// monitor. The label is the short fixed word the work yields at; nothing else is printed. `step:work` and `step:wall` at the
// end say the steps' own time and the run's: the difference is what the pauses cost (#464).

/** A step longer than this (ms by the pacing clock) is said as it ends. */
export const SLOW_STEP_MS = 500;

/** One run's observer: `step:slow` for each slow step, `step:max` once at the end for the longest. */
export function debugStepObserver(): StepObserver {
  let maxLabel = "";
  let maxMs = -1;
  let workMs = 0;
  const began = Date.now();
  return {
    step(label, ms) {
      workMs += ms;
      if (ms > SLOW_STEP_MS) trace("step:slow", label, Math.round(ms));
      if (ms > maxMs) {
        maxMs = ms;
        maxLabel = label;
      }
    },
    end() {
      if (maxMs < 0) return;
      trace("step:max", maxLabel, Math.round(maxMs));
      trace("step:work", undefined, Math.round(workMs));
      trace("step:wall", undefined, Date.now() - began);
    },
  };
}
