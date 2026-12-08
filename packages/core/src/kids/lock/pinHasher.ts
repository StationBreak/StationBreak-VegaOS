// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// MAKES AND CHECKS A `PinHash` (reference `PinHasher` in PinKidsLock.kt): the platform's PBKDF2 (never one written here) over a random
// 16-byte salt, 10,000 rounds, a 20-byte key, compared in constant time. The digest is SHA-1 when the platform lists it (the Fire's
// format), otherwise SHA-256 (MUST 9), and the record says which. A port that rejects, or gives bytes of the wrong length, makes
// the call reject: the lock answers `unavailable`, with no fallback hash, no plaintext and no weak salt.

import type { PbkdfPort } from "./ports";
import {
  HASH_BYTES,
  PIN_ITERATIONS,
  SALT_BYTES,
  constantTimeEqual,
  isPin,
  type PinHash,
} from "./pinHash";

export class PinHasher {
  constructor(private readonly port: PbkdfPort) {}

  /** The hash of `pin` under a new salt. Rejects when the PIN is not four digits, or the platform has no digest or no secure random. */
  async hash(pin: string): Promise<PinHash> {
    if (!isPin(pin)) throw new Error("not a PIN");
    const supported = await this.port.supportedAlgs();
    const alg = supported.includes("sha1")
      ? "sha1"
      : supported.includes("sha256")
        ? "sha256"
        : null;
    if (alg === null) throw new Error("no PBKDF2 digest");
    const salt = await this.port.randomBytes(SALT_BYTES);
    if (!(salt instanceof Uint8Array) || salt.length !== SALT_BYTES)
      throw new Error("salt length");
    const hash = await this.port.derive(
      alg,
      pin,
      salt,
      PIN_ITERATIONS,
      HASH_BYTES,
    );
    if (!(hash instanceof Uint8Array) || hash.length !== HASH_BYTES)
      throw new Error("hash length");
    return { alg, salt, hash, iterations: PIN_ITERATIONS };
  }

  /** Whether `pin` is the PIN `stored` was made from, by its own algorithm, salt and rounds. A different length is a mismatch. */
  async matches(pin: string, stored: PinHash): Promise<boolean> {
    if (!isPin(pin)) return false;
    const derived = await this.port.derive(
      stored.alg,
      pin,
      stored.salt,
      stored.iterations,
      HASH_BYTES,
    );
    return (
      derived instanceof Uint8Array && constantTimeEqual(derived, stored.hash)
    );
  }
}
