// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { SeasonWindow } from "./season";

/** An inclusive range of whole numbers (the Kotlin `IntRange`). */
export interface IntRange {
  readonly first: number;
  readonly last: number;
}

/** True when `value` is in `range`. */
export function inRange(range: IntRange, value: number): boolean {
  return value >= range.first && value <= range.last;
}

/** The lineup's tunable defaults, named once so no other file hard-codes them (`LineupDefaults.kt`). */
export const LineupDefaults = {
  /** A recipe qualifies when its whole pool holds this much airable runtime: 12 hours, in milliseconds. */
  MIN_AIRABLE_RUNTIME_MS: 43_200_000n,
  /**
   * The free on-set: the planner's `PLANNER_PICKS` starters plus the four always-on Odds & Ends channels (33, 66, 99, 199),
   * which cost no seat. It is also the older planner's cap, kept only for `withInferredChoices`, which rebuilds that
   * planner's choices from a stored file; the planner's own picks are capped at `PLANNER_PICKS`.
   */
  CAP: 52,
  /**
   * The seat rule (ADR-0023): the most starters the planner picks by itself. A custom channel, an edited starter, an
   * opt-in starter, the leftovers and a pinned starter outside the top cost no seat, so the lineup is the picks plus those.
   */
  PLANNER_PICKS: 48,
  /** The most previous-rules copies kept for the protected and switched-on starters (the bound of the lineup file). */
  KEEPER_COPIES: 60,
  /** Fewer qualifying recipes than this and the first choice is not finalised yet. */
  FINALISE_THRESHOLD: 5,
  /** The broadcast day starts at this wall-clock time. */
  DAY_START: "06:00",
  /** Numbers kept for the user's own channels: spec 12's reserved band, where a new custom channel is numbered. */
  CUSTOM_NUMBERS: { first: 600, last: 899 } as IntRange,
  /**
   * When the Christmas channels (Snowglobe, Always December) air: late November to the year end, by the viewer's calendar.
   * The seasons are named here once, so a window is one change.
   */
  CHRISTMAS_SEASON: {
    startMonth: 11,
    startDay: 22,
    endMonth: 12,
    endDay: 31,
  } as SeasonWindow,
  /** When the Halloween channels (Spooky Sleepover, Jack-o'-Lantern Lounge) air: September 24 to October 31. */
  HALLOWEEN_SEASON: {
    startMonth: 9,
    startDay: 24,
    endMonth: 10,
    endDay: 31,
  } as SeasonWindow,
} as const;
