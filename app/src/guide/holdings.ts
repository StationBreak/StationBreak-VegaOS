// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  channelHoldingsOf,
  type ChannelDay,
  type ChannelHoldings,
} from "@stationbreak/core";
import type { ProgramInfo } from "./guideModel";

// What a channel holds, read from its day and worded as Fire's `ChannelHoldingsLines` (#757).

export type Describe = (itemId: string) => ProgramInfo | null;

/** What `day` holds, each title named by one of its own programmes: the series' name for a show. */
export function holdingsOfDay(
  day: ChannelDay,
  describe: Describe,
): Promise<ChannelHoldings | null> {
  return channelHoldingsOf(day, async (ids) => {
    const names = new Map();
    for (const item of day.pool) {
      const id = item.seriesId ?? item.id;
      if (!ids.has(id) || names.has(id)) continue;
      const info = describe(item.id);
      const name = info?.kind === "Episode" ? info.seriesName : info?.title;
      if (name) names.set(id, name);
    }
    return names;
  });
}

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "212 hours of programmes (about 9 days) \u00B7 48 titles". */
export function holdingsLine(held: ChannelHoldings): string {
  const days = held.days === null ? "" : ` (about ${held.days} days)`;
  return `${counted(held.hours, "hour")} of programmes${days} \u00B7 ${counted(held.titleCount, "title")}`;
}

/** The label and the names under the hours line; null when no title could be named. */
export function holdingsList(
  held: ChannelHoldings,
): { readonly label: string; readonly names: string } | null {
  if (held.names.length === 0) return null;
  const more = held.more > 0 ? ` + ${held.more} more` : "";
  return {
    label: held.homeTo ? "Home to:" : "Mostly:",
    names: `${held.names.join(", ")}${more}`,
  };
}
