// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The line that says a channel the viewer switched on is on the air (Fire `ChannelReadyNotice`, #776).

import type { LineupResult } from "../data/lineupSource";
import { hiddenReasons } from "../data/plan";
import { rowsOf } from "./channelsModel";

/** Of the channels `switchedOn`, those airing in `run`, in Fire's words; null when none is. */
export function readyLine(
  run: LineupResult,
  switchedOn: ReadonlySet<string>,
): string | null {
  // Nothing to tell of, so no rows to build.
  if (switchedOn.size === 0) return null;
  const ready = rowsOf(run.lineup, {
    lineup: run.lineup,
    hidden: hiddenReasons(run.days),
    nowMs: BigInt(Date.now()),
    boundaryMs: run.boundaryMs,
  }).filter(
    (row) =>
      switchedOn.has(row.id) && row.group === "on" && row.reason === null,
  );
  if (ready.length === 0) return null;
  return ready.length === 1
    ? `${ready[0].number} ${ready[0].name} is on the air`
    : `${ready.length} channels are on the air`;
}
