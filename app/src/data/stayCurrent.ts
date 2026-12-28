// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { AppStateSource } from "../live/watchBackground";

/** The oldest the library may be before it is fetched again (Fire `PERIOD_HOURS` and `SyncTriggerPolicy`: 6 hours). */
export const STAY_CURRENT_MS = 6 * 60 * 60 * 1000;
/** How often an open app asks whether it is that old. */
export const STAY_CHECK_MS = 15 * 60 * 1000;

/**
 * Calls `due` on each return to the foreground (Fire's `ForegroundTrigger`) and every `STAY_CHECK_MS` while the app is not
 * in the background (in place of Fire's periodic job: Vega runs the app's own JS only). `due` decides whether the library
 * is old enough to fetch, and is told which of the two asked. Returns the function that stops watching.
 */
export function watchStayCurrent(
  source: AppStateSource,
  due: (returned: boolean) => void,
): () => void {
  const timer = setInterval(() => {
    if (source.getCurrentState() !== "background") due(false);
  }, STAY_CHECK_MS);
  const change = source.addAppStateListener("change", (state) => {
    if (state === "active") due(true);
  });
  return () => {
    clearInterval(timer);
    change.remove();
  };
}
