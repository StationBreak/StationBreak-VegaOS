// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type * as KeplerCrypto from "@amazon-devices/keplercrypto";
import {
  PIN_ALGS,
  PinHasher,
  PinKidsLock,
  keyValueKidsLockStore,
  type KidsLock,
  type KeyValuePort,
  type KidsLockEvent,
  type LockClock,
  type PbkdfPort,
  type PinAlg,
} from "@stationbreak/core";
import { cryptoPortOf } from "../keystore/keplerCryptoPorts";
import { findFilePort, type FilePort } from "../platform/filePort";
import { slottedFileKeyValueStore } from "./slottedFileStore";

// The Kids Mode lock on this device (docs/design/kids-lock-pin-storage.md): the core's PIN lock (`@stationbreak/core` kids/lock) over the
// platform's PBKDF2 and random bytes (`@amazon-devices/keplercrypto`), the app's plain key-value store and the JS clocks. The PIN pad
// (vega-builder-4) takes the `KidsLock` this builds; nothing else here is for it. Only the shape of the calls is tested off the device
// (kidsLockPlatform.test.ts, with fakes); what the real turbo module does is a device check (the PR body lists them).
//
// Platform calls, read from the installed keplercrypto 2.1.4 typings and README (Crypto.makePbkdf2ContextBuilder, Pbkdf2ContextBuilder
// hashAlgorithm / salt / iterations / buildKeyDerivationContext, KeyDerivationContext.deriveBits(length in bytes),
// makeSymmetricKeyBuilder with KeyPurpose.DERIVE and buildFromRaw, getSupportedDigestAlgorithms, Crypto.getRandom):
//  - the digest is chosen from `getSupportedDigestAlgorithms()`, by its name, never by a name guessed: `PbkdfPort.supportedAlgs` lists
//    only what the platform lists, so a platform without SHA-1 gives SHA-256 (MUST 9) and a record says which;
//  - the PIN reaches the platform as the key of a DERIVE-only, non-exportable symmetric key, from one buffer that is zeroed after the call
//    (the platform may keep its own copy; nothing here does, and the JS string the caller passed is not ours to clear);
//  - random bytes are `Crypto.getRandom` only (the existing validated `cryptoPortOf(...).randomBytes`), never `Math.random`.

type KeplerCryptoModule = typeof KeplerCrypto;
type CryptoInstance = KeplerCrypto.Crypto;

const NAMES: Readonly<Record<PinAlg, RegExp>> = {
  sha1: /^sha-?1$/i,
  sha256: /^sha-?256$/i,
};

/** The platform digest object for `alg`, or undefined when the platform does not list it. */
function digestFor(
  crypto: CryptoInstance,
  alg: PinAlg,
): KeplerCrypto.DigestAlgorithm | undefined {
  return crypto
    .getSupportedDigestAlgorithms()
    .find((d) => NAMES[alg].test(d.name));
}

/** A copy of `bytes` as its own ArrayBuffer (the API takes ArrayBuffers, and a view may be a window on a larger one). */
function bufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

export function pbkdfPortOf(
  kc: KeplerCryptoModule,
  crypto: CryptoInstance,
): PbkdfPort {
  const random = cryptoPortOf(kc, crypto).randomBytes;
  return {
    supportedAlgs: async () =>
      PIN_ALGS.filter((alg) => digestFor(crypto, alg) !== undefined),
    async derive(alg, pin, salt, iterations, length) {
      const digest = digestFor(crypto, alg);
      if (digest === undefined) throw new Error("digest not supported");
      // The PIN is four ASCII digits (the caller checked), one byte each.
      const raw = new Uint8Array(pin.length);
      for (let i = 0; i < pin.length; i++) raw[i] = pin.charCodeAt(i);
      try {
        const keyBuilder = crypto.makeSymmetricKeyBuilder();
        keyBuilder.purposes = [kc.KeyPurpose.DERIVE];
        keyBuilder.exportable = false;
        const secret = await keyBuilder.buildFromRaw(raw.buffer as ArrayBuffer);
        const context = crypto.makePbkdf2ContextBuilder();
        context.hashAlgorithm = digest;
        context.salt = bufferOf(salt);
        context.iterations = iterations;
        const bits = await context
          .buildKeyDerivationContext(secret)
          .deriveBits(length);
        if (!(bits instanceof ArrayBuffer) || bits.byteLength !== length)
          throw new Error("derived length");
        return new Uint8Array(bits.slice(0));
      } finally {
        raw.fill(0);
      }
    },
    randomBytes: random,
  };
}

/** The real PBKDF2 port, or null when keplercrypto cannot be loaded here. Never throws. */
export function findPbkdfPort(): PbkdfPort | null {
  try {
    const kc = require("@amazon-devices/keplercrypto") as KeplerCryptoModule;
    return pbkdfPortOf(kc, new kc.Crypto());
  } catch {
    return null;
  }
}

const UNAVAILABLE: PbkdfPort = {
  supportedAlgs: () => Promise.reject(new Error("no keplercrypto")),
  derive: () => Promise.reject(new Error("no keplercrypto")),
  randomBytes: () => Promise.reject(new Error("no keplercrypto")),
};

// An id for this app run: 32 hex characters from the start time and the monotonic reading at load. Not a secret; it only has to differ
// between runs (two runs would have to start in the same millisecond at the same fractional reading).
function newSessionId(): string {
  const wall = Date.now();
  const mono = Math.floor(
    (typeof performance === "undefined" ? 0 : performance.now()) * 1000,
  );
  const hex = (n: number, width: number): string =>
    n.toString(16).padStart(width, "0").slice(-width);
  return hex(wall, 12) + hex(mono, 12) + hex((wall + mono) % 0x100000000, 8);
}

/** The clocks: `Date.now()` (epoch), `performance.now()` (monotonic within a run, not documented as boot-relative: hence the session id). */
export function jsLockClock(): LockClock {
  return {
    wallMs: () => Date.now(),
    monotonicMs: () =>
      typeof performance === "undefined" ? Number.NaN : performance.now(),
    sessionId: newSessionId(),
  };
}

const NO_STORE: KeyValuePort = {
  getItem: () => Promise.reject(new Error("no file system")),
  setItem: () => Promise.reject(new Error("no file system")),
  removeItem: () => Promise.reject(new Error("no file system")),
};

/**
 * The lock's key-value store: files in two slots, always (see slottedFileStore.ts), never the auto-falling-back the device store. A
 * device whose file system cannot be loaded gets a store that rejects, so the lock reads UNREADABLE (on, narrowest cap, no PIN),
 * permanently: the lock-wiring slice must handle that (the kids cap for the whole app).
 */
export function kidsLockKeyValueStore(
  files: FilePort | null = findFilePort(),
): KeyValuePort {
  return files === null ? NO_STORE : slottedFileKeyValueStore(files);
}

let shared: { lock: KidsLock; report: unknown } | null = null;

/**
 * The Kids Mode lock of this device: ONE per app run, shared by the PIN pad and the settings. A later call may leave `report` out or pass
 * the same one; a different one throws (two owners of one lock's events is a wiring mistake, not something to drop silently).
 */
export function createKidsLock(
  report?: (event: KidsLockEvent) => void,
): KidsLock {
  if (shared !== null) {
    if (report !== undefined && report !== shared.report) {
      throw new Error("The Kids Mode lock already has a different report");
    }
    return shared.lock;
  }
  const lock = new PinKidsLock(
    keyValueKidsLockStore(kidsLockKeyValueStore()),
    jsLockClock(),
    new PinHasher(findPbkdfPort() ?? UNAVAILABLE),
    undefined,
    report,
  );
  shared = { lock, report };
  return lock;
}
