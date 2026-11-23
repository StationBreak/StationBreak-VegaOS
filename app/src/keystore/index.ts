// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  SECRET_STORE_FAILURE,
  secretStoreSuccess,
  type SecretStore,
  type SecretStoreResult,
} from "@stationbreak/core";
import { trace, traceError } from "../debugTrace";
import type { KeyValueStore } from "../storage/deviceStore";
import { storageKeyFor } from "./blobCodec";
import {
  CryptoFileSessionStore,
  type CryptoPort,
  type FilePort,
} from "./cryptoFileStore";
import { KEYSTORE_CONTRACT_VERSION } from "./keystoreContract";
import { KeystoreSessionStore } from "./keystoreSessionStore";
import {
  KeystoreCalls,
  NATIVE_TIMEOUT_MS,
  type KeystoreNative,
} from "./nativeKeystore";

export { findKeystoreNative } from "./nativeKeystore";
export { findCryptoPorts } from "./keplerCryptoPorts";
export { CryptoFileSessionStore } from "./cryptoFileStore";

/** The second backend's platform ports (keplercrypto and the file system); null when they cannot be loaded. */
export interface CryptoFilePorts {
  readonly crypto: CryptoPort;
  readonly files: FilePort;
}

/**
 * Whether a software (REE) keystore may seal the session. FALSE until the owner decides (Phil; docs/design/secret-store.md
 * §4): only a TEE-backed keystore is used, and on a stick with only a software one the feature is inert (the session
 * stays in memory, as before). The native module enforces the same rule on every getter call (PR B); this is the app's
 * own check, so a module that reports a software level as `ok` is still refused.
 */
const ACCEPT_SOFTWARE_KEYSTORE: boolean = false;

/** The trace word for a keystore that is not used, from its reported level. Fixed words only: the level is never printed. */
function refusal(level: string): string {
  if (level === "software") return "software-refused";
  if (level === "tee" || level === "none") return "no-keystore";
  return "unknown-level";
}

/**
 * The store used when there is no usable keystore (docs/design/secret-store.md §4): it keeps nothing. `load` is always
 * none and never reads storage; `save` keeps no copy and reports not stored (the session lives only in the holder, and
 * `close` revokes it). An explicit save or clear of the session key also removes the old ciphertext, which needs no
 * key, so a session from an earlier launch cannot come back after a sign-in or a sign-out here. Nothing is written.
 */
class FallbackSessionStore implements SecretStore {
  constructor(private readonly kv: KeyValueStore) {}

  async load(key: string): Promise<SecretStoreResult<string | null>> {
    return storageKeyFor(key) === null
      ? SECRET_STORE_FAILURE
      : secretStoreSuccess(null);
  }

  async save(key: string): Promise<SecretStoreResult<void>> {
    await this.remove(key);
    return SECRET_STORE_FAILURE;
  }

  async clear(key: string): Promise<SecretStoreResult<void>> {
    return (await this.remove(key))
      ? secretStoreSuccess(undefined)
      : SECRET_STORE_FAILURE;
  }

  toString(): string {
    return "FallbackSessionStore";
  }

  private async remove(key: string): Promise<boolean> {
    const storageKey = storageKeyFor(key);
    if (storageKey === null) return false;
    try {
      await this.kv.removeItem(storageKey);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * The session's store (design §1, §4). Its first call decides, once, between the keystore and the fallback:
 * - no module, or one that speaks another contract version: a packaging defect, so the fallback, and a debug build
 *   says so through `console.error` (`keystore:module-missing`);
 * - `available()` says `unavailable`, or `ok` at a level this app does not accept (a software level while
 *   `ACCEPT_SOFTWARE_KEYSTORE` is false, or a level it does not know): the fallback (the trace names why:
 *   `software-refused`, `no-keystore` or `unknown-level`);
 * - `ok` at the TEE level: the keystore.
 * A probe that fails or times out decides nothing: that call fails, and the next call probes again. A fallback decision
 * never removes anything by itself.
 */
export function createSessionStore(
  native: KeystoreNative | null,
  kv: KeyValueStore,
  timeoutMs: number = NATIVE_TIMEOUT_MS,
  cryptoFile: CryptoFilePorts | null = null,
): SecretStore {
  // Where a session goes when the native keystore is not used (docs/design/secret-store.md §4b): the crypto-file backend
  // when its ports are there, else the store that keeps nothing.
  const unused = (): SecretStore => {
    if (cryptoFile === null) return new FallbackSessionStore(kv);
    trace("keystore:backend", "crypto-file");
    return new CryptoFileSessionStore(cryptoFile.crypto, cryptoFile.files, kv);
  };
  let decided: SecretStore | null = null;
  let probing: Promise<SecretStore | null> | null = null;

  const decide = async (): Promise<SecretStore | null> => {
    if (native === null) {
      traceError("keystore:module-missing", "absent");
      return unused();
    }
    const calls = new KeystoreCalls(native, timeoutMs);
    const probe = await calls.available();
    if (probe.kind === "error") {
      trace("keystore:probe", "failed");
      return null;
    }
    const { contract, status, level } = probe.value;
    if (contract !== KEYSTORE_CONTRACT_VERSION) {
      traceError("keystore:module-missing", "contract");
      return unused();
    }
    const usable =
      status === "ok" &&
      (level === "tee" || (level === "software" && ACCEPT_SOFTWARE_KEYSTORE));
    if (!usable) {
      trace("keystore:unavailable", refusal(level));
      return unused();
    }
    trace("keystore:ok", level === "tee" ? "tee" : "software");
    return new KeystoreSessionStore(calls, kv);
  };

  const store = (): Promise<SecretStore | null> => {
    if (decided !== null) return Promise.resolve(decided);
    if (probing === null) {
      probing = decide().then(
        (result) => {
          decided = result;
          probing = null;
          return result;
        },
        () => {
          probing = null;
          return null;
        },
      );
    }
    return probing;
  };

  return {
    async load(key) {
      const chosen = await store();
      return chosen === null ? SECRET_STORE_FAILURE : chosen.load(key);
    },
    async save(key, value) {
      const chosen = await store();
      return chosen === null ? SECRET_STORE_FAILURE : chosen.save(key, value);
    },
    async clear(key) {
      const chosen = await store();
      return chosen === null ? SECRET_STORE_FAILURE : chosen.clear(key);
    },
  };
}
