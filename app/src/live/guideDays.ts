import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";

// Where today's broadcast day ends, for the guide. The day after is the engine's whole schedule for every channel (hundreds of
// milliseconds on a laptop, seconds on a stick, all on the JS thread, so no key is handled meanwhile), so it is built only when
// the viewer's guide reaches the end of today (#287), never when the guide opens. No React or Vega imports.

/** The latest end of any live channel's day, in ms; undefined when no channel has a day to follow. */
export function dayEndMs(days: readonly ChannelDay[]): number | undefined {
  let end: bigint | null = null;
  for (const day of days) {
    if (day.hidden !== null) continue;
    if (end === null || day.epochEndMs > end) end = day.epochEndMs;
  }
  return end === null ? undefined : Number(end);
}
