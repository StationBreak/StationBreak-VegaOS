// Debug builds only (started from index.js behind a literal `__DEV__`, so a Release bundle folds it away): one interval, once a
// second, that says when the JS thread did not answer for more than two seconds between two runs (the stick's ANR "Thread
// Monitor", JSReactThread). A line is the gap between two runs in whole ms, a number and a fixed word, nothing else. No UI.
import { trace } from "./debugTrace";

const EVERY_MS = 1000;
// More than this (two seconds) between two runs of the interval is a stall (the interval itself is late by a little on a busy
// thread, and it runs every second).
const STALL_MS = 2000;

/** Starts the watch; the returned function stops it. */
export function startStallWatch(): () => void {
  let last = Date.now();
  const id = setInterval(() => {
    const now = Date.now();
    const gap = now - last;
    last = now;
    // Debug builds only: the JS thread did not answer for this long (ms).
    if (gap > STALL_MS) trace("jsheart", "stall", gap);
  }, EVERY_MS);
  return () => {
    clearInterval(id);
  };
}
