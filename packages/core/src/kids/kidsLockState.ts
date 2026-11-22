// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// THE KIDS MODE LOCK'S NUMBER RULE (reference #789, #993; `KidsLock.kt` in core/domain/kids): which channel numbers can be
// seen or tuned while Kids Mode is on. Pure data and one pure function: no PIN, no storage, no clock. The PIN lock that
// turns it on and off is a separate part (it is not here).

/**
 * How far up the channel numbers Kids Mode reaches: while it is on, only channels numbered 1 to the cap's number can be
 * seen or tuned. The 1 to 99 numbers are the young bands' alone (Kids 1 to 33, Family 34 to 66, Teen 67 to 99), so every
 * cap keeps to them. The order is narrowest first.
 */
export const KIDS_CAPS = ["kids", "family", "teen"] as const;
export type KidsCap = (typeof KIDS_CAPS)[number];

const UP_TO: Readonly<Record<KidsCap, number>> = {
  kids: 33,
  family: 66,
  teen: 99,
};

/** The cap a new lock starts with, and the one an unreadable stored cap reads as: the narrowest. */
export const DEFAULT_KIDS_CAP: KidsCap = "kids";

/** The highest channel number `cap` lets through. */
export function kidsCapUpTo(cap: KidsCap): number {
  return UP_TO[cap];
}

/**
 * What the Kids Mode lock is now: whether it is `enabled`, its `cap`, and whether a PIN is set (`pinSet`). It never
 * carries the PIN or anything derived from it.
 */
export interface KidsLockState {
  readonly enabled: boolean;
  readonly cap: KidsCap;
  readonly pinSet: boolean;
}

/**
 * Whether a channel numbered `number` can be seen and tuned: every channel while the lock is off; while it is on, only
 * one numbered 1 to the cap. A channel with no number is hidden then, and so is a number that is not a whole one (the
 * reference's `Int` cannot be one). Fails closed: a cap value that is not one of `KIDS_CAPS` (a damaged state) reads as
 * the narrowest, never as no cap.
 */
export function kidsLockAllows(
  state: KidsLockState,
  number: number | null,
): boolean {
  if (!state.enabled) return true;
  if (number === null || !Number.isInteger(number)) return false;
  const upTo: number | undefined = UP_TO[state.cap];
  return number >= 1 && number <= (upTo ?? UP_TO[DEFAULT_KIDS_CAP]);
}
