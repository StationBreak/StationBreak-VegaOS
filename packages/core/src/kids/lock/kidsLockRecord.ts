// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// EVERYTHING THE KIDS MODE LOCK KEEPS ON THE DEVICE (reference `KidsLockRecord` in KidsLockStore.kt) and its strict codec
// (docs/design/kids-lock-pin-storage.md, MUSTs 3, 4 and 7). One JSON text. It reads back only as exactly what was written:
// `typeof` checks, a fixed key set, finite non-negative whole numbers, strict base64, a 16-byte salt and a 20-byte hash, the
// rounds on an allowlist of one, a known version, the cap through an exact match. Anything else is UNREADABLE, never repaired,
// never coerced. A record that is not consistent with itself is unreadable too, with or without the armed marker.

import { KIDS_CAPS, type KidsCap, type KidsLockState } from "../kidsLockState";
import {
  HASH_BYTES,
  PIN_ITERATIONS,
  SALT_BYTES,
  fromBase64,
  isPinAlg,
  toBase64,
  type PinHash,
} from "./pinHash";
import { DEFAULT_LOCKOUT_POLICY } from "./lockoutPolicy";

export const RECORD_VERSION = 1;

/**
 * What is kept: whether the lock is `enabled`, its `cap`, the PIN as a `PinHash` (null while none is set), the `failures` counted
 * since the last right PIN, and the lockout those started: when it started (`lockedAtMs`, wall clock) and ends (`lockedUntilMs`),
 * the monotonic reading when it started (`lockedAtElapsedMs`) and the id of the app run that read it (`lockedSession`), which is
 * the only run the reading may be compared with (MUST 7). All four are 0 or "" when no lockout runs.
 */
export interface KidsLockRecord {
  readonly enabled: boolean;
  readonly cap: KidsCap;
  readonly pin: PinHash | null;
  readonly failures: number;
  readonly lockedAtMs: number;
  readonly lockedUntilMs: number;
  readonly lockedAtElapsedMs: number;
  readonly lockedSession: string;
}

/** The record of a lock that was never used: off, the narrowest cap, no PIN, nothing counted. */
export const EMPTY_RECORD: KidsLockRecord = Object.freeze({
  enabled: false,
  cap: "kids",
  pin: null,
  failures: 0,
  lockedAtMs: 0,
  lockedUntilMs: 0,
  lockedAtElapsedMs: 0,
  lockedSession: "",
});

/** The record with no wrong PIN counted and no lockout running. */
export function withoutLockout(record: KidsLockRecord): KidsLockRecord {
  return {
    ...record,
    failures: 0,
    lockedAtMs: 0,
    lockedUntilMs: 0,
    lockedAtElapsedMs: 0,
    lockedSession: "",
  };
}

/**
 * What the lock exposes of the record, built field by field: never the PIN or anything made from it. A lock that cannot be read
 * is on at the narrowest cap with no PIN (`UNREADABLE_STATE`).
 */
export function stateOf(record: KidsLockRecord): KidsLockState {
  return {
    enabled: record.enabled,
    cap: record.cap,
    pinSet: record.pin !== null,
  };
}

/** What an unreadable lock reads as: on, the narrowest cap, no PIN. It fails closed; nothing can turn it off or set a PIN over it. */
export const UNREADABLE_STATE: KidsLockState = Object.freeze({
  enabled: true,
  cap: "kids",
  pinSet: false,
});

const KEYS = [
  "v",
  "enabled",
  "cap",
  "pin",
  "failures",
  "lockedAtMs",
  "lockedUntilMs",
  "lockedAtElapsedMs",
  "lockedSession",
] as const;
const PIN_KEYS = ["alg", "salt", "hash", "iterations"] as const;
const SESSION = /^[0-9a-f]{32}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  o: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  const own = Object.keys(o);
  return (
    own.length === keys.length &&
    keys.every((k) => Object.prototype.hasOwnProperty.call(o, k))
  );
}

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function decodePin(value: unknown): PinHash | null | undefined {
  if (value === null) return null;
  if (!isObject(value) || !hasExactKeys(value, PIN_KEYS)) return undefined;
  const salt = fromBase64(value.salt);
  const hash = fromBase64(value.hash);
  if (!isPinAlg(value.alg) || value.iterations !== PIN_ITERATIONS)
    return undefined;
  if (salt === null || salt.length !== SALT_BYTES) return undefined;
  if (hash === null || hash.length !== HASH_BYTES) return undefined;
  return { alg: value.alg, salt, hash, iterations: PIN_ITERATIONS };
}

/** The record `text` holds, or null when it is anything else. Never throws. */
export function decodeRecord(text: unknown): KidsLockRecord | null {
  if (typeof text !== "string") return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw) || !hasExactKeys(raw, KEYS)) return null;
  if (raw.v !== RECORD_VERSION) return null;
  const {
    enabled,
    cap,
    failures,
    lockedAtMs,
    lockedUntilMs,
    lockedAtElapsedMs,
    lockedSession,
  } = raw;
  if (typeof enabled !== "boolean") return null;
  if (
    typeof cap !== "string" ||
    !(KIDS_CAPS as readonly string[]).includes(cap)
  )
    return null;
  if (
    !count(failures) ||
    !count(lockedAtMs) ||
    !count(lockedUntilMs) ||
    !count(lockedAtElapsedMs)
  )
    return null;
  if (typeof lockedSession !== "string") return null;
  const pin = decodePin(raw.pin);
  if (pin === undefined) return null;
  const record: KidsLockRecord = {
    enabled,
    cap: cap as KidsCap,
    pin,
    failures,
    lockedAtMs,
    lockedUntilMs,
    lockedAtElapsedMs,
    lockedSession,
  };
  return isConsistent(record) ? record : null;
}

// A record that contradicts itself is a damaged one (MUST 4): the lock on with no PIN, a count with no PIN, a lockout with no
// count, no start, a start after its end or one longer than the longest, a lockout's reading without a session (or the reverse).
function isConsistent(r: KidsLockRecord): boolean {
  if (r.enabled && r.pin === null) return false;
  if (r.failures > 0 && r.pin === null) return false;
  if (r.lockedUntilMs === 0) {
    return (
      r.lockedAtMs === 0 && r.lockedAtElapsedMs === 0 && r.lockedSession === ""
    );
  }
  const length = r.lockedUntilMs - r.lockedAtMs;
  return (
    r.failures > 0 &&
    r.lockedAtMs > 0 &&
    length > 0 &&
    length <= DEFAULT_LOCKOUT_POLICY.longestMs &&
    SESSION.test(r.lockedSession)
  );
}

/** The text to keep for `record` (the key order is fixed). Throws on a record the decoder would refuse, so nothing unreadable is ever written. */
export function encodeRecord(record: KidsLockRecord): string {
  const pin =
    record.pin === null
      ? null
      : {
          alg: record.pin.alg,
          salt: toBase64(record.pin.salt),
          hash: toBase64(record.pin.hash),
          iterations: record.pin.iterations,
        };
  const text = JSON.stringify({
    v: RECORD_VERSION,
    enabled: record.enabled,
    cap: record.cap,
    pin,
    failures: record.failures,
    lockedAtMs: record.lockedAtMs,
    lockedUntilMs: record.lockedUntilMs,
    lockedAtElapsedMs: record.lockedAtElapsedMs,
    lockedSession: record.lockedSession,
  });
  if (decodeRecord(text) === null) throw new Error("record not storable");
  return text;
}
