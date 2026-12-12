// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** How many steps the first-run flow has: Server, Sign in, Libraries (Fire `StepHeadline.STEP_COUNT`). */
export const STEP_COUNT = 3;

/** The line above a first-run headline (Fire's `step_marker`, "Step %1$d of %2$d"); `step` is 1 to `STEP_COUNT`. */
export function stepMarker(step: number): string {
  return `Step ${step} of ${STEP_COUNT}`;
}
