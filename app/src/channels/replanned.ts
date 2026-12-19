// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelNumber } from "@stationbreak/core/src/engine/lineup/lineup";
import type { LineupResult } from "../data/lineupSource";
import type { ViewerChoices } from "./viewerChoices";

// What closing the Channels screen gives the live screen: the lineup already loaded, planned again at `nowMs` with the
// viewer's choices (no second look at the library), and everything else about the load kept. Pure, so it is tested
// without React.

/** `run` planned again with `choices` at `nowMs`, and the "Use my collections" switch when the viewer turned it. */
export function replanned(
  run: LineupResult,
  choices: ViewerChoices,
  nowMs: bigint,
  household?: boolean,
  reset?: boolean,
): LineupResult {
  const planned = run.replan(choices, nowMs, household, reset);
  return {
    ...run,
    nowMs,
    finalised: planned.lineup.finalised,
    channels: planned.channels,
    timings: {
      ...run.timings,
      planMs: planned.timings.planMs,
      daysMs: planned.timings.daysMs,
    },
    lineup: planned.lineup,
    days: planned.days,
    describe: planned.describe,
    daysAt: planned.daysAt,
    prepareDays: planned.prepareDays,
    nextDays: planned.nextDays,
    boundaryMs: planned.boundaryMs,
    replan: planned.replan,
  };
}

/** The number channel `id` is shown at in `run`'s lineup, or null when it has none or is not there. */
export function numberOfChannel(run: LineupResult, id: string): number | null {
  const channel = run.lineup.channels.find((c) => c.id.value === id);
  return channel === undefined ? null : channelNumber(channel);
}
