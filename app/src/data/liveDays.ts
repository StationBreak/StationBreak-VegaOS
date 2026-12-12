import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";

// Which broadcast day the live screen holds, and when to build the next one. A planned day ends at a boundary (the
// device's day start); a screen left on past it would read "Off air" for every channel of a lineup that has content.
// Pure: the builder is passed in (`PlannedDays.daysAt`). No React or Vega imports.

/** Builds every switched-on channel's day for the moment `atMs` (milliseconds since the epoch) of the planned lineup. */
export type DaysAt = (atMs: bigint) => readonly ChannelDay[];

const LIVE = (day: ChannelDay): boolean => day.hidden === null;

/** True when a channel that has content holds a day that does not contain `nowMs`. */
export function daysStale(days: readonly ChannelDay[], nowMs: number): boolean {
  const now = BigInt(Math.floor(nowMs));
  return days.some(
    (day) => LIVE(day) && (now < day.epochStartMs || now >= day.epochEndMs),
  );
}

/**
 * The first moment at which `days` are stale (`daysStale`): the earliest end of any channel's day, or null when no channel has
 * content. The channels' days can end at different moments (a channel's own epoch length), and the rollover is needed as soon
 * as ANY of them is over, so this is the moment to have the next days ready for.
 */
export function earliestEnd(days: readonly ChannelDay[]): bigint | null {
  let end: bigint | null = null;
  for (const day of days) {
    if (!LIVE(day)) continue;
    if (end === null || day.epochEndMs < end) end = day.epochEndMs;
  }
  return end;
}

/** The first moment past the latest end of any channel's day, or null when no channel has content. */
export function nextBoundary(days: readonly ChannelDay[]): bigint | null {
  let boundary: bigint | null = null;
  for (const day of days) {
    if (!LIVE(day)) continue;
    if (boundary === null || day.epochEndMs > boundary)
      boundary = day.epochEndMs;
  }
  return boundary;
}

/**
 * The days to use at `nowMs`: `days` while every channel's day holds the moment, else the days built for it. If the
 * build throws, or gives back nothing, the old days stay (an old day is a plain "Off air", not a crash).
 */
export function currentDays(
  days: readonly ChannelDay[],
  daysAt: DaysAt,
  nowMs: number,
): readonly ChannelDay[] {
  if (!daysStale(days, nowMs)) return days;
  try {
    const fresh = daysAt(BigInt(Math.floor(nowMs)));
    return fresh.length === 0 ? days : fresh;
  } catch {
    return days;
  }
}

/**
 * The day after `days`: built for the first moment past the latest end of any channel's day, for a guide window that
 * crosses the boundary. Empty when there is nothing to follow or the build fails.
 */
export function followingDays(
  days: readonly ChannelDay[],
  daysAt: DaysAt,
): readonly ChannelDay[] {
  const boundary = nextBoundary(days);
  if (boundary === null) return [];
  try {
    return daysAt(boundary);
  } catch {
    return [];
  }
}
