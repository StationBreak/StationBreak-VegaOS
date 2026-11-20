// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The contract between the app and the native `StationBreakKeystore` turbo module (docs/design/secret-store.md §5),
// defined once, here. The native side (PR B, native/keystore/) uses the same version, method names and error codes; a
// test there greps the C++ for each of them. A module that reports another version is treated as missing.

export const KEYSTORE_MODULE_NAME = "StationBreakKeystore";

export const KEYSTORE_CONTRACT_VERSION = 1;

export const KEYSTORE_METHODS = [
  "available",
  "seal",
  "open",
  "deleteKey",
] as const;

/** How many arguments each method takes (the native `addMethod` arity). */
export const KEYSTORE_METHOD_ARITY = {
  available: 0,
  seal: 2,
  open: 3,
  deleteKey: 0,
} as const satisfies Record<(typeof KEYSTORE_METHODS)[number], number>;

/** The values `available()` reports as `status`. */
export const KEYSTORE_STATUS_VALUES = ["ok", "unavailable"] as const;

/** The keys of what `available()` and `seal()` resolve with. The native module sets exactly these. */
export const KEYSTORE_RESULT_KEYS = {
  available: ["contract", "status", "level"],
  seal: ["ivB64", "ctB64", "created"],
} as const;

/**
 * The only things a native call may reject with (as the rejection's message). Anything else, a timeout included, is
 * read as `failed`.
 * - `unavailable`: no usable private keystore (none, a refused software level, no access).
 * - `keyMissing`, `keyInvalid`: a key-level fault: the key and the blob are deleted.
 * - `badTag`: the blob does not authenticate: the blob is deleted.
 * - `failed`: anything else; transient: nothing is deleted.
 */
export const KEYSTORE_ERROR_CODES = [
  "unavailable",
  "keyMissing",
  "keyInvalid",
  "badTag",
  "failed",
] as const;

export type KeystoreErrorCode = (typeof KEYSTORE_ERROR_CODES)[number];
