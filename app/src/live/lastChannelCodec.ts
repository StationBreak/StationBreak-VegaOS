// The pure part of the last-channel record (see lastChannel.ts for the store): the saved channel, its key, its text, and
// where the live screen opens on it. No storage, React or Vega imports.
import type { ChannelDay } from "@stationbreak/core";
import { channelNumber, ratingRank } from "@stationbreak/core";
import { plannerKey } from "../storage/plannerKey";
import { flipEntries } from "./onAir";

const KEY_PREFIX = "stationbreak.lastchannel.v1.";

// The reference reads a longer id as absent (a damaged file), and so do we.
export const MAX_ID_LENGTH = 256;

/** The last channel: its planner id, and the number it had when it was saved (null when the save had none). */
export interface SavedChannel {
  readonly id: string;
  readonly number: number | null;
}

/** The store key for `server` and `user`, or null when either is not a planner id. */
export function lastChannelKey(server: string, user: string): string | null {
  return plannerKey(KEY_PREFIX, server, user);
}

/** The record text: the id, then on a second line the number when there is one. */
export function encodeSaved(channel: SavedChannel): string {
  return channel.number === null
    ? channel.id
    : `${channel.id}\n${String(channel.number)}`;
}

/** The saved channel in `text`, or null when there is none or its id is blank or implausibly long. */
export function decodeSaved(text: string | null): SavedChannel | null {
  if (text === null) return null;
  const lines = text.split("\n");
  const id = lines[0].trim();
  if (id === "" || id.length > MAX_ID_LENGTH) return null;
  const second = (lines[1] ?? "").trim();
  const number = /^[0-9]{1,9}$/.test(second) ? Number(second) : null;
  return { id, number };
}

const PG_TIER = ratingRank("PG") as number;

/** Fire `firstOpenGroup`: 0 for a PG ceiling, 1 for one below PG, 2 for a higher one or none. */
function openGroup(rank: number | null): number {
  if (rank === PG_TIER) return 0;
  return rank !== null && rank < PG_TIER ? 1 : 2;
}

/**
 * Where nobody has chosen yet (Fire's `choose`, #375): anyone may be in the room, so the lowest PG channel, else the
 * lowest held below PG, else the lowest. Null when no channel can be flipped to.
 */
function firstOpen(days: readonly ChannelDay[]): number | null {
  const rank = new Map(days.map((d) => [d.channel.id.value, d.ceilingRank]));
  // The sort is stable, so each group stays in number order.
  const [best] = [...flipEntries(days)].sort(
    (a, b) =>
      openGroup(rank.get(a.id) ?? null) - openGroup(rank.get(b.id) ?? null),
  );
  return best?.number ?? null;
}

/**
 * The channel number the screen opens on (the reference's `LiveChannel.choose` and `neighbourOfGone`): the saved channel
 * while the lineup has it (found by id, whatever its number is now); else, when it has left, the next higher number than
 * the one the lineup still lists for it (a channel switched off or hidden), else the number saved with it, else the next
 * lower; else `firstOpen`. While Family Mode is on (`locked`), a saved channel that can't be flipped to opens the first
 * channel in number order instead, with no neighbour (#789). Null when no channel can be flipped to.
 */
export function openChannelFor(
  days: readonly ChannelDay[],
  saved: SavedChannel | null,
  locked = false,
): number | null {
  const flippable = flipEntries(days);
  if (flippable.length === 0) return null;
  if (saved === null) return firstOpen(days);
  const kept = flippable.find((e) => e.id === saved.id);
  if (kept !== undefined) return kept.number;
  if (locked) return flippable[0]!.number;
  const listed = days.find((d) => d.channel.id.value === saved.id);
  const was =
    (listed === undefined ? null : channelNumber(listed.channel)) ??
    saved.number;
  if (was === null) return firstOpen(days);
  const next = flippable.find((e) => e.number > was);
  if (next !== undefined) return next.number;
  const before = [...flippable].reverse().find((e) => e.number < was);
  return before === undefined ? firstOpen(days) : before.number;
}
