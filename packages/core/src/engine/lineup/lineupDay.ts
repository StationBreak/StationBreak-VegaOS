// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../model/channelId";
import { orderingMode } from "../../rules/types";
import type { Lineup, LineupChannel } from "./lineup";
import { rulesFor } from "./lineupRoll";

// "On the air on day d" (spec 23, D1): the one definition the planner, the edits and the day build (`core:domain`'s
// `LineupDays`) all read, so what the planner protects, what the basis keeps and what the day build airs agree.

/**
 * How long one broadcast day of a resolved starter or a leftovers channel is, in milliseconds: the timing every one of
 * them resolves to (`LineupDefaults.DAY_START`, the format's 24-hour epoch). This is `RecipeResolver.DAY_MS`, which
 * is not ported yet; the resolver's port takes this constant over.
 */
export const RECIPE_DAY_MS = 86_400_000n;

/**
 * One broadcast day: from `startMs` up to `endMs`, the next day's start (milliseconds since 1970). The day-boundary
 * predicates take one, so they are decided by the day and never by the moment asked about: every lookup of one day
 * agrees. `core:domain` makes a channel's from the scheduler's epochs; the planner and the edits, which see no
 * scheduler, make the lineup's from the boundary they are given (`lineupDayEndingAt`, `lineupDayStartingAt`).
 */
export interface LineupDay {
  readonly startMs: bigint;
  readonly endMs: bigint;
}

/** The day from `startMs` to `endMs`. Throws `RangeError` where the Kotlin `init` block's `require` fails. */
export function createLineupDay(startMs: bigint, endMs: bigint): LineupDay {
  if (!(endMs > startMs)) throw new RangeError("A day ends after it starts");
  return { startMs, endMs };
}

/** The lineup's day that ends at `boundaryMs`, the next broadcast-day start: today, for the planner. */
export function lineupDayEndingAt(boundaryMs: bigint): LineupDay {
  return createLineupDay(boundaryMs - RECIPE_DAY_MS, boundaryMs);
}

/** The lineup's day that starts at `boundaryMs`: the first day a change waiting for the boundary applies to. */
export function lineupDayStartingAt(boundaryMs: bigint): LineupDay {
  return createLineupDay(boundaryMs, boundaryMs + RECIPE_DAY_MS);
}

/**
 * Whether `channel` starts on a later day than `day`: switched on (by the planner) for a boundary at or after the
 * day's end (`onSinceMs` a time ahead). Nothing of it airs on `day`. A viewer's switch-on in the middle of a day
 * (`onSinceMs` then) is on the air that very day.
 */
export function startsAfter(channel: LineupChannel, day: LineupDay): boolean {
  return channel.onSinceMs >= day.endMs;
}

/**
 * Whether `channel` has left the lineup by `day`: it leaves (`leavesAtMs`) at or before the day's start, so nothing of
 * it airs on `day`. One that leaves at the next boundary is still on the air today.
 */
export function leavesBy(channel: LineupChannel, day: LineupDay): boolean {
  const leavesAtMs = channel.leavesAtMs;
  return leavesAtMs !== null && leavesAtMs <= day.startMs;
}

/** Whether `channel` is on the air on `day`: on, started by then (`startsAfter`) and not left (`leavesBy`). */
export function isOnAirOn(channel: LineupChannel, day: LineupDay): boolean {
  return (
    channel.state === "on" &&
    !startsAfter(channel, day) &&
    !leavesBy(channel, day)
  );
}

/**
 * Whether `channel` is curated on the day that starts at `dayStartMs` (spec 23, F2): an unedited starter whose rules
 * for that day (`rulesFor`) are in the curated order and whose recipe is one of `recipeKeys` (the catalog's: the
 * curation reads the recipe). Any other channel, a custom one, an edited starter and a leftovers channel, airs its own
 * pool. Says nothing of whether it is on the air (`isOnAirOn`).
 */
export function isCuratedOn(
  channel: LineupChannel,
  dayStartMs: bigint,
  recipeKeys: ReadonlySet<string>,
): boolean {
  const source = channel.source;
  return (
    source.kind === "starter" &&
    !source.edited &&
    orderingMode(rulesFor(source, dayStartMs)) === "curated" &&
    recipeKeys.has(source.recipeKey)
  );
}

/**
 * The curated on-set of `day`: the channels on the air that day (`isOnAirOn`) that are curated on it (`isCuratedOn`).
 * What the curation homes titles over that day when no basis holds it.
 */
export function curatedOn(
  lineup: Lineup,
  day: LineupDay,
  recipeKeys: ReadonlySet<string>,
): ReadonlySet<ChannelId> {
  // Keyed by the ID's text: a channel ID is a value, so a set of them holds each once (a Kotlin `HashSet`).
  const out = new Map<string, ChannelId>();
  for (const channel of lineup.channels) {
    if (
      isOnAirOn(channel, day) &&
      isCuratedOn(channel, day.startMs, recipeKeys)
    ) {
      out.set(channel.id.value, channel.id);
    }
  }
  return new Set(out.values());
}
