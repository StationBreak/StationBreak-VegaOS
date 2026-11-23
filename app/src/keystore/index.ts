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
 * §4): only a TEE-backed keystore is used, and where only a software one is reported the session is NOT stored at all (it
 * stays in memory, as before): the crypto-file backend's weaker threat model (§4b) was accepted for a keystore that is
 * unavailable, not for one that is refused. The native module enforces the same rule on every getter call (PR B); this is
 * the app's own check, so a module that reports a software level as `ok` is still refused.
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
 * The keystore's store plus the crypto-file backend's leftovers (docs/design/secret-store.md §4b). A launch whose keystore
 * was unavailable kept its session in the crypto-file backend; a later launch whose keystore works reads only its own store,
 * so that session would be stranded (never revoked, never wiped). So:
 * - `load`: the keystore's own session if it has one; else the leftover, which is handed back (the repository then restores
 *   it, or revokes it when a sign-in replaces it) and moved into the keystore, then wiped from the crypto-file backend;
 * - `save` and `clear`: after the keystore's own, the leftover is wiped (a failed wipe fails a `clear`).
 * A leftover that is damaged is wiped by its own store; one that cannot be read decides nothing and the keystore's answer
 * stands. A leftover found beside a session the keystore already holds (only a failed wipe makes that) is wiped without
 * being revoked, since this interface cannot hand back two sessions.
 */
class NativeStore implements SecretStore {
  constructor(
    private readonly own: SecretStore,
    private readonly leftovers: SecretStore | null,
  ) {}

  async load(key: string): Promise<SecretStoreResult<string | null>> {
    const mine = await this.own.load(key);
    if (this.leftovers === null || mine.kind === "failure") return mine;
    const kept = await this.leftovers.load(key);
    if (mine.value !== null) {
      if (kept.kind === "success" && kept.value !== null) {
        await this.leftovers.clear(key);
      }
      return mine;
    }
    if (kept.kind === "failure" || kept.value === null) return mine;
    // Moved, not copied: the leftover goes only once the keystore holds it. If the keystore cannot take it, the session is
    // still returned (it restores) and the leftover stays for the next launch.
    if ((await this.own.save(key, kept.value)).kind === "success") {
      await this.leftovers.clear(key);
    }
    return secretStoreSuccess(kept.value);
  }

  async save(key: string, value: string): Promise<SecretStoreResult<void>> {
    const saved = await this.own.save(key, value);
    if (saved.kind === "success") await this.leftovers?.clear(key);
    return saved;
  }

  async clear(key: string): Promise<SecretStoreResult<void>> {
    const mine = await this.own.clear(key);
    const theirs = (await this.leftovers?.clear(key)) ?? mine;
    return mine.kind === "success" && theirs.kind === "success"
      ? mine
      : SECRET_STORE_FAILURE;
  }

  toString(): string {
    return "NativeStore";
  }
}

/**
 * The session's store (design §1, §4, §4b). Its first call decides, once, between three stores:
 * - **the crypto-file backend** (§4b) when the native keystore is *absent or unavailable*: no module (a debug build says so
 *   through `console.error`, `keystore:module-missing`), or `available()` says `unavailable` (or rejects with `unavailable`),
 *   which is what the stick does (status unavailable, NotSupportedError). Without its ports (keplercrypto or the file system
 *   cannot load) this is the store that keeps nothing;
 * - **the store that keeps nothing** (the session lives only in memory, as before) when the keystore is present but
 *   *refused*: a module that speaks another contract version (a packaging defect, `keystore:module-missing`), or `ok` at a
 *   level this app does not accept (a software level while `ACCEPT_SOFTWARE_KEYSTORE` is false, or a level it does not
 *   know; the trace names why: `software-refused` or `unknown-level`). The crypto-file backend's threat model was accepted
 *   for a keystore that cannot be used, not for one that is refused;
 * - **the keystore** at the TEE level, with `leftovers` (below).
 * A probe that fails or times out decides nothing: that call fails, and the next call probes again. A decision never removes
 * anything by itself.
 *
 * `leftovers` (the crypto-file backend) is handed to the keystore store, so a session an earlier launch kept there (the
 * keystore was unavailable then and is usable now) is neither stranded nor kept past its sign-out: see `NativeStore`.
 */
export function createSessionStore(
  native: KeystoreNative | null,
  kv: KeyValueStore,
  timeoutMs: number = NATIVE_TIMEOUT_MS,
  cryptoFile: CryptoFilePorts | null = null,
): SecretStore {
  // `legacy` is the key-value store whose old blob the backend removes when it is the one holding the session. As the
  // keystore's leftovers it must NOT be given: that blob is then the keystore's own.
  const cryptoFileStore = (
    legacy: KeyValueStore | null,
  ): CryptoFileSessionStore | null =>
    cryptoFile === null
      ? null
      : new CryptoFileSessionStore(cryptoFile.crypto, cryptoFile.files, legacy);
  // The native keystore is absent or unavailable (docs/design/secret-store.md §4b): the crypto-file backend when its ports
  // are there, else the store that keeps nothing.
  const unavailable = (): SecretStore => {
    const backend = cryptoFileStore(kv);
    if (backend === null) return new FallbackSessionStore(kv);
    trace("keystore:backend", "crypto-file");
    return backend;
  };
  let decided: SecretStore | null = null;
  let probing: Promise<SecretStore | null> | null = null;

  const decide = async (): Promise<SecretStore | null> => {
    if (native === null) {
      traceError("keystore:module-missing", "absent");
      return unavailable();
    }
    const calls = new KeystoreCalls(native, timeoutMs);
    const probe = await calls.available();
    if (probe.kind === "error") {
      // The module rejecting with `unavailable` is the keystore saying it cannot be used: the same as status unavailable.
      if (probe.code === "unavailable") {
        trace("keystore:unavailable", "no-keystore");
        return unavailable();
      }
      trace("keystore:probe", "failed");
      return null;
    }
    const { contract, status, level } = probe.value;
    if (contract !== KEYSTORE_CONTRACT_VERSION) {
      // Present but wrong: a packaging defect, not an unavailable keystore. The session stays in memory.
      traceError("keystore:module-missing", "contract");
      return new FallbackSessionStore(kv);
    }
    if (status === "unavailable") {
      trace("keystore:unavailable", refusal(level));
      return unavailable();
    }
    const usable =
      status === "ok" &&
      (level === "tee" || (level === "software" && ACCEPT_SOFTWARE_KEYSTORE));
    if (!usable) {
      // Present and working, at a level this app refuses: the session stays in memory.
      trace("keystore:unavailable", refusal(level));
      return new FallbackSessionStore(kv);
    }
    trace("keystore:ok", level === "tee" ? "tee" : "software");
    return new NativeStore(
      new KeystoreSessionStore(calls, kv),
      cryptoFileStore(null),
    );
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
