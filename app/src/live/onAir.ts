import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import { channelNumber } from "@stationbreak/core/src/engine/lineup/lineup";

// What is on a channel now, what comes when a block ends, and which channel a flip lands on. No React or Vega imports.
// The engine decides all of it: `Day.whatsOn` finds the block (an edge belongs to the later block) and the offset into
// the media; `ChannelDay.hidden` says a channel is empty today. This file only reads those answers as plain numbers
// (milliseconds since the Unix epoch are far below 2^53) and orders the flip as the reference's `FlipOrder.kt` does.

export type OffAirReason =
  /** The channel has nothing today (`ChannelDay.hidden`). */
  | "empty"
  /** The moment is after the day the lineup was built for: the days need building again. */
  | "dayOver"
  | "dayNotStarted";

export type OnAir =
  | {
      readonly kind: "program";
      readonly channel: number;
      /** The id of the channel actually picked (`LineupChannel.id.value`), so the Kids Mode lock asks about that channel and not about a number. */
      readonly channelId: string;
      readonly name: string;
      readonly itemId: string;
      readonly blockStartMs: number;
      readonly blockEndMs: number;
      /** How far into the media the block's start plus the time elapsed puts the picture. */
      readonly offsetMs: number;
    }
  | {
      readonly kind: "slate";
      readonly channel: number;
      /** The id of the channel actually picked (`LineupChannel.id.value`), so the Kids Mode lock asks about that channel and not about a number. */
      readonly channelId: string;
      readonly name: string;
      readonly blockStartMs: number;
      readonly blockEndMs: number;
    }
  | {
      readonly kind: "offAir";
      readonly channel: number;
      /** The id of the channel actually picked (`LineupChannel.id.value`), so the Kids Mode lock asks about that channel and not about a number. */
      readonly channelId: string;
      readonly name: string;
      readonly reason: OffAirReason;
    };

export function dayOfChannel(
  days: readonly ChannelDay[],
  channel: number,
): ChannelDay | undefined {
  return days.find((d) => channelNumber(d.channel) === channel);
}

/** What `channel` airs at `nowMs`, or null when no channel has that number. */
export function onAirAt(
  days: readonly ChannelDay[],
  channel: number,
  nowMs: number,
): OnAir | null {
  const channelDay = dayOfChannel(days, channel);
  if (channelDay === undefined) return null;
  const { name, day } = channelDay;
  const channelId = channelDay.channel.id.value;
  const offAir = (reason: OffAirReason): OnAir => ({
    kind: "offAir",
    channel,
    channelId,
    name,
    reason,
  });
  if (channelDay.hidden !== null) return offAir("empty");
  const t = BigInt(nowMs);
  if (t < day.startMs) return offAir("dayNotStarted");
  if (t >= day.endMs) return offAir("dayOver");
  const { block, offsetMs } = day.whatsOn(t, 0);
  const blockStartMs = Number(block.startMs);
  const blockEndMs = Number(block.endMs);
  if (block.content.kind === "Program" && offsetMs !== null) {
    return {
      kind: "program",
      channel,
      channelId,
      name,
      itemId: block.content.itemId,
      blockStartMs,
      blockEndMs,
      offsetMs: Number(offsetMs),
    };
  }
  return { kind: "slate", channel, channelId, name, blockStartMs, blockEndMs };
}

/** Milliseconds until the block ends (never negative), or null when nothing is on air. */
export function msUntilBlockEnd(air: OnAir, nowMs: number): number | null {
  if (air.kind === "offAir") return null;
  return Math.max(0, air.blockEndMs - nowMs);
}

/**
 * What airs once `air`'s block is over: the block that starts at its end. `nowMs` is when the timer fired; a timer that
 * fires a little early still asks about the block's end, so it advances rather than staying in the same block.
 */
export function afterBlock(
  days: readonly ChannelDay[],
  air: OnAir,
  nowMs: number,
): OnAir | null {
  const at = air.kind === "offAir" ? nowMs : Math.max(nowMs, air.blockEndMs);
  return onAirAt(days, air.channel, at);
}

/** The channels a flip visits, in number order: numbered channels that are not empty today (`FlipOrder`), with their ids. */
export function flipEntries(
  days: readonly ChannelDay[],
): readonly { readonly id: string; readonly number: number }[] {
  const entries: { id: string; number: number }[] = [];
  for (const d of days) {
    const n = channelNumber(d.channel);
    if (n !== null && d.hidden === null) {
      entries.push({ id: d.channel.id.value, number: n });
    }
  }
  return entries.sort((a, b) => a.number - b.number);
}

/** The numbers a flip visits (`FlipOrder`). */
export function flipOrder(days: readonly ChannelDay[]): readonly number[] {
  return flipEntries(days).map((e) => e.number);
}

export type FlipDirection = "up" | "down";

/**
 * The channel after `from` in `direction`, wrapping. `from` need not be in the order (a channel that has gone): up gives
 * the lowest number above it, else wraps to the first; down the highest below it, else the last. Null when no channel
 * can be flipped to.
 */
export function stepChannel(
  days: readonly ChannelDay[],
  from: number,
  direction: FlipDirection,
): number | null {
  const order = flipOrder(days);
  if (order.length === 0) return null;
  if (direction === "up") {
    return order.find((n) => n > from) ?? order[0];
  }
  for (let i = order.length - 1; i >= 0; i--) {
    if (order[i] < from) return order[i];
  }
  return order[order.length - 1];
}

/** The lowest flippable channel: where the screen starts. */
export function firstChannel(days: readonly ChannelDay[]): number | null {
  return flipOrder(days)[0] ?? null;
}
