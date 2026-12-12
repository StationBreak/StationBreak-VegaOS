import type { YieldNow } from "@stationbreak/core/src/engine/stepping";
// Lets the JS thread answer: a timer or an input callback that was waiting runs before the caller carries on. The planner and
// the day build are long synchronous work, and a thread monitor kills an app whose JS thread does not answer for seconds, so
// they pause between steps with this (data/plan.ts). Always `setTimeout(0)`: it goes through the native timer module, so
// the pause is a trip through the native event loop. `setImmediate` is not used: React Native 0.83 shims it on
// `queueMicrotask` (Libraries/Core/Timers/immediateShim.js), and a microtask runs before anything native gets a turn.
// No React or Vega imports.
//
// Two profiles. `yieldNow` is for work the viewer waits on (the launch from stored days and lineup): one native trip per turn.
// `backgroundYield` is for the work behind the screen (the refresh after launch, the saves, `warmLayouts`, `prepareDays`): it
// waits `BACKGROUND_PAUSE_MS`, so the thread is idle in between.

/** How long a background pause idles (ms). */
// Device evidence (#462, Fire TV Stick, release builds): the app was killed as AppNotResponding ("JSReactThread unresponsive",
// the Lifecycle Manager's 5,000 ms thread monitor) about 38 s after the first frame, during the background refresh, though no
// single JS step was long and the JS thread kept logging up to the kill. With `setTimeout(resolve, 16)` it was still killed;
// with `setTimeout(resolve, 50)` there was no kill in 5 minutes. Back-to-back paced turns starve the monitor, so background
// work needs real idle time between slices. Launch-critical work does not (50 ms made the days restore about 5 s slower).
export const BACKGROUND_PAUSE_MS = 50;

/** The pause between two steps of long work (a core `YieldNow`). */
export const yieldNow: YieldNow = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

/** The pause between two steps of background work: `BACKGROUND_PAUSE_MS` of idle time (a core `YieldNow`). */
export const backgroundYield: YieldNow = () =>
  new Promise((resolve) => {
    setTimeout(resolve, BACKGROUND_PAUSE_MS);
  });
