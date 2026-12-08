// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// THE STORED FORM OF A PIN (reference `PinHash` in KidsLockStore.kt, `PinHasher` in PinKidsLock.kt, `isPin`): never the PIN itself,
// a PBKDF2 hash of it under its own random salt, with the algorithm and rounds it was made with. Pure: no platform call here (the
// platform's PBKDF2 and random bytes sit behind `PbkdfPort`, ports.ts). docs/design/kids-lock-pin-storage.md sections 4 and 8.
//
// A four-digit PIN has 10,000 values, so the hash does not hide the PIN from someone who can copy the file: the lockout is the
// real defence, and it stops guessing on the TV only. A cabinet lock, not a security boundary.

/** The digests a record may name (MUST 9). The Fire's is SHA-1; the platform may not have it, then SHA-256 (never a hash written in JS). */
export const PIN_ALGS = Object.freeze(["sha1", "sha256"] as const);
export type PinAlg = (typeof PIN_ALGS)[number];

/** PBKDF2 rounds: the Fire's number, and the only one a record may hold (a strict allowlist of one). */
export const PIN_ITERATIONS = 10_000;
export const SALT_BYTES = 16;
/** The derived key: 160 bits, as the Fire's `KEY_BITS`, for either digest. */
export const HASH_BYTES = 20;
export const PIN_LENGTH = 4;

export interface PinHash {
  readonly alg: PinAlg;
  readonly salt: Uint8Array;
  readonly hash: Uint8Array;
  readonly iterations: number;
}

/** A PIN is exactly four ASCII digits (the Fire's `isPin`). The length check is separate so no trailing newline or other digit script passes. */
export function isPin(pin: unknown): pin is string {
  return (
    typeof pin === "string" &&
    pin.length === PIN_LENGTH &&
    /^[0-9]{4}$/.test(pin)
  );
}

/** Whether `name` is one of the digests a record may name. */
export function isPinAlg(name: unknown): name is PinAlg {
  return name === "sha1" || name === "sha256";
}

/**
 * Equal bytes, compared without stopping at the first difference. A different length is not equal (the lengths are not secret).
 * No early exit: every byte is read, and the differences are accumulated.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n =
      (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63]! : "=";
    out += i + 2 < bytes.length ? B64[n & 63]! : "=";
  }
  return out;
}

/** Strict base64 (standard alphabet, padded, canonical): anything that does not re-encode to the same text is null. */
export function fromBase64(text: unknown): Uint8Array | null {
  if (typeof text !== "string" || text.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  const pad = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - pad);
  let at = 0;
  for (let i = 0; i < text.length; i += 4) {
    let n = 0;
    for (let j = 0; j < 4; j++) {
      const c = text[i + j]!;
      n = (n << 6) | (c === "=" ? 0 : B64.indexOf(c));
    }
    for (let j = 0; j < 3; j++) {
      if (at < bytes.length) bytes[at++] = (n >> (16 - 8 * j)) & 255;
    }
  }
  return toBase64(bytes) === text ? bytes : null;
}
