// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelNumber } from "@stationbreak/core";
import { StepsCancelled } from "@stationbreak/core";
import type { LineupResult } from "../data/lineupSource";
import type { ViewerChoices } from "./viewerChoices";

// What closing the Channels screen gives the live screen: the lineup already loaded, planned again at `nowMs` with the
// viewer's choices (no second look at the library), and everything else about the load kept. Pure, so it is tested
// without React.

// The replan that is wanted: a close while an earlier replan runs supersedes it (that one stops at its next step with
// `StepsCancelled`), so only the last close's lineup is ever handed back or stored.
let wanted = 0;

/** `run` planned again, paced (the JS thread answers between steps), with `choices` at `nowMs`, and the "Use my collections" switch when the viewer turned it. */
export async function replanned(
  run: LineupResult,
  choices: ViewerChoices | null,
  nowMs: bigint,
  household?: boolean,
  reset?: boolean,
): Promise<LineupResult & { readonly keep?: () => void }> {
  const mine = ++wanted;
  const planned = await run.replanAsync(choices, nowMs, household, reset, {
    isLive: () => mine === wanted,
  });
  // Superseded while its last slice ran: dropped, as `StepsCancelled` drops it earlier.
  if (mine !== wanted) throw new StepsCancelled();
  return {
    ...run,
    keep: planned.keep,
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
    library: planned.library,
    describe: planned.describe,
    daysAt: planned.daysAt,
    prepareDays: planned.prepareDays,
    boundaryMs: planned.boundaryMs,
    replanAsync: planned.replanAsync,
    edit: planned.edit,
  };
}

/** The number channel `id` is shown at in `run`'s lineup, or null when it has none or is not there. */
export function numberOfChannel(run: LineupResult, id: string): number | null {
  const channel = run.lineup.channels.find((c) => c.id.value === id);
  return channel === undefined ? null : channelNumber(channel);
}

/** The ID of the channel at `number` in `run`'s lineup, or null when none is. */
export function channelAt(run: LineupResult, number: number): string | null {
  const channel = run.lineup.channels.find((c) => channelNumber(c) === number);
  return channel === undefined ? null : channel.id.value;
}

/** The number that the channel at `number` in `from` has in `to`, or null when it is gone. */
export function renumbered(
  from: LineupResult,
  to: LineupResult,
  number: number,
): number | null {
  const id = channelAt(from, number);
  return id === null ? null : numberOfChannel(to, id);
}
