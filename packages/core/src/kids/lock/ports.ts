// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// WHAT THE KIDS MODE LOCK NEEDS FROM THE DEVICE, as small ports (core has no platform import). The app implements them over
// `keplercrypto`, AsyncStorage and the JS clocks (app/src/kids/); tests pass fakes.

import type { PinAlg } from "./pinHash";

/** The platform's PBKDF2 and secure random bytes (docs/design/kids-lock-pin-storage.md section 4, items 4). Every call may reject: the lock then answers `unavailable`. */
export interface PbkdfPort {
  /** The digests the platform lists for PBKDF2, among `PIN_ALGS`. Read on the device, not assumed. */
  supportedAlgs(): Promise<readonly PinAlg[]>;
  /** `length` bytes of PBKDF2 over the four ASCII digits of `pin`, with `alg`, `salt` and `iterations`. The port checks the length it gets back. */
  derive(
    alg: PinAlg,
    pin: string,
    salt: Uint8Array,
    iterations: number,
    length: number,
  ): Promise<Uint8Array>;
  /** `length` secure random bytes. Never `Math.random`: with no secure source it rejects. */
  randomBytes(length: number): Promise<Uint8Array>;
}

/** The slice of a key-value store the lock uses. A call that fails REJECTS: the lock reads that as an unreadable record, never as nothing stored. */
export interface KeyValuePort {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** The clocks of the lockout: the wall clock (epoch milliseconds, `Date.now()`), a monotonic reading and the id of this app run. */
export interface LockClock {
  wallMs(): number;
  /** Milliseconds on a clock that only goes forward within one app run (`performance.now()`). It is only ever compared with a reading of the SAME `sessionId`. */
  monotonicMs(): number;
  /** 32 lowercase hex characters, new for every app run (MUST 7); not a secret. */
  readonly sessionId: string;
}
