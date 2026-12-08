// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  PinHasher,
  PinKidsLock,
  keyValueKidsLockStore,
  type KidsLock,
  type KeyValuePort,
  type KidsLockEvent,
  type LockClock,
  type PbkdfPort,
} from "@stationbreak/core";
import { findFilePort, type FilePort } from "../platform/filePort";
import { findPbkdfPort } from "./pbkdfPort";
import { slottedFileKeyValueStore } from "./slottedFileStore";

// The Kids Mode lock on this device (docs/design/kids-lock-pin-storage.md): the core's PIN lock (`@stationbreak/core` kids/lock) over the
// platform's PBKDF2 and random bytes (`@amazon-devices/keplercrypto`), the app's plain key-value store and the JS clocks. The PIN pad
// (vega-builder-4) takes the `KidsLock` this builds; nothing else here is for it. Only the shape of the calls is tested off the device
// (kidsLockPlatform.test.ts, with fakes); what the real turbo module does is a device check (the PR body lists them).
//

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
