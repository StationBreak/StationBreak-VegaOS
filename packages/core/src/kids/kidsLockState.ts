// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// THE KIDS MODE LOCK'S NUMBER RULE (reference #789, #993; `KidsLock.kt` in core/domain/kids): which channel numbers can be
// seen or tuned while Kids Mode is on. Pure data and one pure function: no PIN, no storage, no clock. The PIN lock that
// turns it on and off is a separate part (it is not here).

/**
 * How far up the channel numbers Kids Mode reaches: while it is on, only channels numbered 1 to the cap's number can be
 * seen or tuned. The 1 to 99 numbers are the young bands' alone (Kids 1 to 33, Family 34 to 66, Teen 67 to 99), so every
 * cap keeps to them. The order is narrowest first.
 */
export const KIDS_CAPS = Object.freeze(["kids", "family", "teen"] as const);
export type KidsCap = (typeof KIDS_CAPS)[number];

const UP_TO: Readonly<Record<KidsCap, number>> = Object.freeze({
  kids: 33,
  family: 66,
  teen: 99,
});

/** The cap a new lock starts with, and the one an unreadable stored cap reads as: the narrowest. */
export const DEFAULT_KIDS_CAP: KidsCap = "kids";

/**
 * The cap `value` is: itself when it is exactly one of `KIDS_CAPS`, and the narrowest for anything else (a damaged or
 * deserialised value, a different case, `__proto__`, `undefined`). The one reader of a cap, so none is ever looked up
 * as a property of a plain object.
 */
export function readKidsCap(value: unknown): KidsCap {
  switch (value) {
    case "kids":
    case "family":
    case "teen":
      return value;
    default:
      return DEFAULT_KIDS_CAP;
  }
}

/** The highest channel number `cap` lets through: always 33, 66 or 99. */
export function kidsCapUpTo(cap: KidsCap): number {
  return UP_TO[readKidsCap(cap)];
}

/**
 * The floor of a channel that does not exist (`NO_FLOOR`): `kidsLockAllows` with it decides by the number alone. Pass it only
 * for a bare number with no channel to ask, and never from a choke point that can resolve the channel: a channel always gives
 * its own floor (`ChannelFloors.of`, #1097, #1108), and a number that maps to no channel is denied, not given `NO_FLOOR`.
 */
export const NO_FLOOR = 1;

/**
 * What the Kids Mode lock is now: whether it is `enabled`, its `cap`, and whether a PIN is set (`pinSet`). It never
 * carries the PIN or anything derived from it. `offAir` is only ever set by the hours of operation (#789, ADR-0033): the TV is
 * off the air, so the lock is on and allows no channel at all; the stored lock never has it. A missing `offAir` is on the air,
 * as the reference's default `false` is.
 */
export interface KidsLockState {
  readonly enabled: boolean;
  readonly cap: KidsCap;
  readonly pinSet: boolean;
  readonly offAir?: boolean;
}

/**
 * Whether a channel numbered `number` can be seen and tuned: every channel while the lock is off; while it is on, only
 * one numbered 1 to the cap. A channel with no number is hidden then, and so is a number that is not a whole one (the
 * reference's `Int` cannot be one), and every channel while `offAir`. `floor` is the lowest number the channel may have
 * (`ChannelFloors`, #1097): one numbered below it is hidden too, so a stored lineup not yet moved up (an Adult channel at 40)
 * never shows in a young band. A caller with no channel passes `NO_FLOOR`. Fails closed: only a real boolean `false` for
 * `enabled` opens everything, so a damaged or deserialised state (0, "", null, undefined, a missing field) reads as on; only a
 * missing `offAir` or a real `false` is on the air, so any other value reads as off the air; a cap that is not exactly one of
 * `KIDS_CAPS` reads as the narrowest, never as no cap; a floor that is not a number hides the channel. This is the single
 * place that decides visibility.
 */
export function kidsLockAllows(
  state: KidsLockState,
  number: number | null,
  floor: number,
): boolean {
  // Fails closed on a null or non-object state (a damaged or deserialised one): nothing is allowed.
  if (typeof state !== "object" || state === null) return false;
  if (state.offAir !== undefined && state.offAir !== false) return false;
  if (state.enabled === false) return true;
  if (number === null || !Number.isInteger(number)) return false;
  // `typeof`: a loose comparison reads null as 0 and "34" as 34, which would open a channel on a damaged floor.
  if (typeof floor !== "number" || !(number >= floor)) return false;
  return number >= 1 && number <= kidsCapUpTo(readKidsCap(state.cap));
}
