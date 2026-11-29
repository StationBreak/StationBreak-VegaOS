import type { YieldNow } from "@stationbreak/core/src/engine/stepping";
// Lets the JS thread answer: a timer or an input callback that was waiting runs before the caller carries on. The planner and
// the day build are long synchronous work, and a thread monitor kills an app whose JS thread does not answer for seconds, so
// they pause between steps with this (data/plan.ts). Always `setTimeout(0)`: it goes through the native timer module, so
// the pause is a trip through the native event loop. `setImmediate` is not used: React Native 0.83 shims it on
// `queueMicrotask` (Libraries/Core/Timers/immediateShim.js), and a microtask runs before anything native gets a turn.
// No React or Vega imports.

/** The pause between two steps of long work (a core `YieldNow`). */
export const yieldNow: YieldNow = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
