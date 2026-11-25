import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import { DEFAULT_HOURS, floorToSlot, HOUR_MS } from "../guide/guideModel";

// Whether the guide needs the day after today's. Building a day is the engine's whole schedule for every channel (hundreds of
// milliseconds on a laptop, many seconds on a stick), so it is only done when the guide's window runs past the end of the
// day, and the live screen does it after the guide is on screen (#284). No React or Vega imports.

/**
 * True when the guide's window (`DEFAULT_HOURS` from the half hour `nowMs` is in, as `Guide` opens it) runs past the end of
 * every live channel's day, so the next day has cells the window can show. False when no channel has a day to follow.
 */
export function nextDayNeeded(
  days: readonly ChannelDay[],
  nowMs: number,
): boolean {
  let boundary: bigint | null = null;
  for (const day of days) {
    if (day.hidden !== null) continue;
    if (boundary === null || day.day.endMs > boundary) boundary = day.day.endMs;
  }
  if (boundary === null) return false;
  return boundary < BigInt(floorToSlot(nowMs) + DEFAULT_HOURS * HOUR_MS);
}
