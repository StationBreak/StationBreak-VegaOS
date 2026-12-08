// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// WHEN WRONG PINS LOCK PIN ENTRY OUT (reference `LockoutPolicy` in PinKidsLock.kt): every `freeTries`-th wrong PIN in a row starts a
// lockout, the first `firstMs` long, each next one twice the last, never longer than `longestMs`.

export interface LockoutPolicy {
  readonly freeTries: number;
  readonly firstMs: number;
  readonly longestMs: number;
}

export const DEFAULT_LOCKOUT_POLICY: LockoutPolicy = Object.freeze({
  freeTries: 5,
  firstMs: 30_000,
  longestMs: 3_600_000,
});

/** The lockout, in milliseconds, that `failures` wrong PINs in a row start, or null when that many start none. */
export function lockoutAfter(
  policy: LockoutPolicy,
  failures: number,
): number | null {
  if (failures <= 0 || failures % policy.freeTries !== 0) return null;
  let lockout = policy.firstMs;
  let doublings = failures / policy.freeTries - 1;
  while (doublings > 0 && lockout < policy.longestMs) {
    lockout *= 2;
    doublings--;
  }
  return Math.min(lockout, policy.longestMs);
}

/** How many more wrong PINs, after `failures`, start the next lockout. */
export function triesLeft(policy: LockoutPolicy, failures: number): number {
  return policy.freeTries - (failures % policy.freeTries);
}
