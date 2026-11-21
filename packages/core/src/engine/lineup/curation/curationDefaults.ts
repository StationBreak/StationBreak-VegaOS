// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * A 64-bit signed whole number as the Kotlin `Long` wraps it: `value` modulo 2^64, as two's complement. The curation's
 * `Long` values are `bigint`; this is applied after every multiply and shift (and to the sums that follow them), so an
 * overflow wraps as it does on the JVM instead of growing without bound.
 */
export function wrapLong(value: bigint): bigint {
  return BigInt.asIntN(64, value);
}

/** The smaller of two `Long` values (the Kotlin `minOf`). */
export function minLong(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

/** The larger of two `Long` values (the Kotlin `maxOf`). */
export function maxLong(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

const SHARE_DIVISOR = 4n;
const SHARE_FLOOR_MS = 3_600_000n;

/** The curation's tunables: safe defaults in one place. Later curation tasks read them. */
export const CurationDefaults = {
  /** The least a channel must air in a day to be worth a number: 12 hours. */
  MIN_USABLE_MS: 43_200_000n,

  /** The fewest titles a grown-up channel needs. */
  MIN_TITLES: 6,

  /** The least a `niche` recipe (the catalog's single lane of a niche theme) must air: 6 hours. */
  MIN_USABLE_MS_NICHE: 21_600_000n,

  /** The fewest titles a niche recipe needs. */
  MIN_TITLES_NICHE: 4,

  /** The fewest titles a kid channel needs. */
  MIN_TITLES_KIDS: 4,

  /** The floor of the share cap: one hour. */
  SHARE_FLOOR_MS,

  /** Guests may take GUEST_NUM / GUEST_DEN of the airtime (3 / 7, at most 30 %). */
  GUEST_NUM: 3,
  GUEST_DEN: 7,

  /** The most guest spots one title gets. */
  MAX_GUESTS: 2,

  /** A guest's tone counts for a fourth. */
  GUEST_TONE_DIVISOR: 4,

  /** The selection rounds. */
  ROUNDS: 6,

  /** The most hours a channel's score counts: 80 hours, in ms. */
  SCORE_HOURS_CAP_MS: 288_000_000n,

  /** A channel's score: 1500 an anchor up to 4 anchors, and 100 a title up to 30 titles. */
  SCORE_ANCHOR_POINTS: 1_500n,
  SCORE_ANCHOR_CAP: 4,
  SCORE_TITLE_POINTS: 100n,
  SCORE_TITLE_CAP: 30,

  /** The weight of an anchor title, a home title and a guest title. */
  WEIGHT_ANCHOR: 3,
  WEIGHT_HOME: 2,
  WEIGHT_GUEST: 1,

  /** The one share cap: a quarter of `totalMs` (truncating division), at least `SHARE_FLOOR_MS`. */
  shareCapMs(totalMs: bigint): bigint {
    return maxLong(totalMs / SHARE_DIVISOR, SHARE_FLOOR_MS);
  },
} as const;
