import type { YieldNow } from "@stationbreak/core/src/engine/stepping";
// Lets the JS thread answer: a timer or an input callback that was waiting runs before the caller carries on. The planner and
// the day build are long synchronous work, and a thread monitor kills an app whose JS thread does not answer for seconds, so
// they pause between steps with this (data/plan.ts). `setImmediate` where the runtime has it (it does not wait for a frame),
// else `setTimeout(0)`. No React or Vega imports.

/** The pause between two steps of long work (a core `YieldNow`). */
export const yieldNow: YieldNow = () => {
  return new Promise((resolve) => {
    if (typeof setImmediate === "function") setImmediate(resolve);
    else setTimeout(resolve, 0);
  });
};
