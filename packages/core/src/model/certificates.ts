// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { ModelError } from "./types";

const HEX_DIGITS = "0123456789ABCDEF";
const NIBBLE_BITS = 4;
const NIBBLE_MASK = 0xf;
const BYTE_MASK = 0xff;
const HEX_PER_BYTE = 2;
const PIN_SIZE = 32;

import { concealClass, concealFields } from "./concealed";

const HASH_SALT = Math.floor(Math.random() * 0x7fffffff);

/**
 * The SHA-256 of a certificate's SubjectPublicKeyInfo (its "SPKI"): what a user trusts and what is stored (spec 05,
 * Unit 3). It is not the hash a browser shows, which covers the whole certificate. The hashing happens in the adapter;
 * this is the value. It holds a copy of its bytes, compares in constant time, and `toString` shows nothing of it
 * (nothing logs a fingerprint). A pin isn't a secret, but it is not diagnostic data either.
 */
export class SpkiPin {
  static readonly SIZE = PIN_SIZE;

  private readonly bytes: readonly number[];

  constructor(bytes: Uint8Array) {
    checkSpkiPin(bytes);
    this.bytes = Array.from(bytes);
    concealFields(this);
  }

  /** The 64 upper-case hex digits, which is how a pin is stored and, grouped, how it is shown. */
  get hex(): string {
    let text = "";
    for (const byte of this.bytes) {
      text += HEX_DIGITS.charAt((byte >> NIBBLE_BITS) & NIBBLE_MASK);
      text += HEX_DIGITS.charAt(byte & NIBBLE_MASK);
    }
    return text;
  }

  toByteArray(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }

  /** True when `other` holds the same bytes. Takes the same time wherever they differ. */
  matches(other: SpkiPin): boolean {
    let difference = 0;
    for (let index = 0; index < PIN_SIZE; index++) {
      const mine = this.bytes[index] ?? 0;
      const theirs = other.bytes[index] ?? 0;
      difference |= (mine & BYTE_MASK) ^ (theirs & BYTE_MASK);
    }
    return difference === 0;
  }

  equals(other: unknown): boolean {
    return other instanceof SpkiPin && this.matches(other);
  }

  hashCode(): number {
    let hash = 1;
    for (const byte of this.bytes) {
      hash = (Math.imul(31, hash) + byte) | 0;
    }
    // Salted per process, so it is not a stable fingerprint of the pin if it is ever logged.
    return hash ^ HASH_SALT;
  }

  toString(): string {
    return "SpkiPin(***)";
  }

  toJSON(): string {
    return "SpkiPin(***)";
  }
}

/** Throws [ModelError] with the Kotlin `init`'s reason when the bytes are not exactly one SHA-256. */
export function checkSpkiPin(bytes: Uint8Array): void {
  if (bytes.length !== PIN_SIZE) {
    throw new ModelError(`An SPKI pin is ${PIN_SIZE} bytes`);
  }
}

/** A [SpkiPin] that holds its own copy of `bytes`. */
export function spkiPin(bytes: Uint8Array): SpkiPin {
  return new SpkiPin(bytes);
}

/** The pin written as `hex` (either case), or null when `text` isn't exactly [SpkiPin.SIZE] bytes of hex. */
export function spkiPinFromHex(text: string): SpkiPin | null {
  if (text.length !== PIN_SIZE * HEX_PER_BYTE) return null;
  const upper = text.toUpperCase();
  const bytes = new Uint8Array(PIN_SIZE);
  for (let index = 0; index < PIN_SIZE; index++) {
    const high = HEX_DIGITS.indexOf(upper.charAt(index * HEX_PER_BYTE));
    const low = HEX_DIGITS.indexOf(upper.charAt(index * HEX_PER_BYTE + 1));
    if (high < 0 || low < 0) return null;
    bytes[index] = (high << NIBBLE_BITS) | low;
  }
  return new SpkiPin(bytes);
}

/**
 * What a TLS failure says about the certificate the server presented, and nothing else (Angua (Security), spec 05
 * Unit 3): the `spki` pin captured in the failed handshake, whether the leaf is `selfSigned` (it verifies under its own
 * public key), and its validity dates as epoch milliseconds. No certificate, subject or SANs. `toString` shows none of
 * it. The trust screen shows `spki` and, if the user confirms, stores exactly it: there is no second fetch.
 */
export class CertificateEvidence {
  readonly spki: SpkiPin;
  readonly selfSigned: boolean;
  readonly notBeforeMillis: bigint;
  readonly notAfterMillis: bigint;

  constructor(
    spki: SpkiPin,
    selfSigned: boolean,
    notBeforeMillis: bigint,
    notAfterMillis: bigint,
  ) {
    this.spki = spki;
    this.selfSigned = selfSigned;
    this.notBeforeMillis = notBeforeMillis;
    this.notAfterMillis = notAfterMillis;
    concealFields(this);
  }

  /** True when `other` is evidence with the same pin, self-signed flag and validity dates. */
  equals(other: unknown): boolean {
    return (
      other instanceof CertificateEvidence &&
      this.spki.equals(other.spki) &&
      this.selfSigned === other.selfSigned &&
      this.notBeforeMillis === other.notBeforeMillis &&
      this.notAfterMillis === other.notAfterMillis
    );
  }

  toString(): string {
    return "CertificateEvidence(***)";
  }

  toJSON(): string {
    return "CertificateEvidence(***)";
  }
}

/** A [CertificateEvidence] from its four parts (the Kotlin constructor, which has no `require`). */
export function certificateEvidence(
  spki: SpkiPin,
  selfSigned: boolean,
  notBeforeMillis: bigint,
  notAfterMillis: bigint,
): CertificateEvidence {
  return new CertificateEvidence(
    spki,
    selfSigned,
    notBeforeMillis,
    notAfterMillis,
  );
}

concealClass(SpkiPin.prototype);
concealClass(CertificateEvidence.prototype);
