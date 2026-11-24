// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  SECRET_STORE_FAILURE,
  secretStoreSuccess,
  type SecretStore,
  type SecretStoreResult,
} from "@stationbreak/core";
import { trace, traceError } from "../debugTrace";
import type { FilePort } from "../platform/filePort";
import type { KeyValueStore } from "../storage/keyValueStore";
import { storageKeyFor } from "./blobCodec";
import { CryptoFileLeftovers, type OrphanHook } from "./leftovers";
import { CryptoFileSessionStore, type CryptoPort } from "./cryptoFileStore";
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

export interface SessionStoreOptions {
  /** The longest a native call may take before it counts as failed (default `NATIVE_TIMEOUT_MS`). */
  readonly timeoutMs?: number;
  /**
   * Finds the crypto-file backend's ports. Called lazily, at most once, and only when a decision needs them (so a probe that
   * fails never loads keplercrypto); a thunk that throws or returns null means no crypto-file backend.
   */
  readonly cryptoFile?: () => CryptoFilePorts | null;
  /** Revokes a crypto-file session found beside another one (design §4b); see `OrphanHook`. */
  readonly onOrphan?: OrphanHook | null;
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
  /**
   * `leftovers`, when given, is the crypto-file backend's record from an earlier launch that used it (this launch's keystore
   * is present but refused). `load` hands its session back (the app restores it in memory); `save` and `clear` delete it
   * afterwards, revoking a session they find that was never handed back, and a `clear` that cannot read it is a failed
   * clear (design §4b).
   */
  constructor(
    private readonly kv: KeyValueStore,
    private readonly leftovers: CryptoFileLeftovers | null = null,
  ) {}

  async load(key: string): Promise<SecretStoreResult<string | null>> {
    if (storageKeyFor(key) === null) return SECRET_STORE_FAILURE;
    // Handed back, not deleted: the record goes only after the repository has had the session to revoke it (a `save` or a
    // `clear` that follows). A TV app killed before then leaves it for the next launch to hand back again.
    const kept = await this.leftovers?.read(key);
    return secretStoreSuccess(kept?.value ?? null);
  }

  async save(key: string): Promise<SecretStoreResult<void>> {
    await this.remove(key);
    await this.leftovers?.retire(key);
    return SECRET_STORE_FAILURE;
  }

  async clear(key: string): Promise<SecretStoreResult<void>> {
    const removed = await this.remove(key);
    const wiped = (await this.leftovers?.retire(key)) ?? "wiped";
    return removed && wiped === "wiped"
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
 * so that session would be stranded. See `CryptoFileLeftovers` for the rule: a leftover is deleted only after a read of it
 * has succeeded here, and a session in it that was not handed back to the repository (found beside a different keystore
 * session, or found only at delete time) is revoked through `onOrphan` before it is deleted.
 * - `load`: the keystore's own session if it has one (a leftover beside it is revoked, then deleted); else the leftover,
 *   handed back (the repository restores it, or revokes it when a sign-in replaces it) and moved into the keystore; a keystore
 *   load that failed still hands the leftover back, unmoved;
 * - `save` and `clear`: after the keystore's own, the leftover is retired (a clear that cannot is a failed clear).
 */
class NativeStore implements SecretStore {
  // The session this store last loaded or saved: live in this process, so a leftover that is the same session is not an
  // orphan and is never revoked (design §4b).
  private held: string | null = null;

  constructor(
    private readonly own: SecretStore,
    private readonly leftovers: CryptoFileLeftovers | null,
  ) {}

  async load(key: string): Promise<SecretStoreResult<string | null>> {
    const mine = await this.own.load(key);
    // The leftover is read whatever the keystore answered: a keystore that failed this call must not leave a session
    // unread, to be deleted unrevoked by a later save.
    const kept = await this.leftovers?.read(key);
    const left = kept?.value ?? null;
    if (mine.kind === "failure") {
      // The keystore's own state is unknown: the leftover is handed back as it is, and not moved.
      return left === null ? mine : secretStoreSuccess(left);
    }
    if (mine.value !== null) this.held = mine.value;
    if (mine.value !== null) {
      // A leftover beside a session the keystore holds cannot be handed back as well: it is revoked here (unless it is the
      // same session, a move that left its copy), and only then deleted.
      if (left !== null)
        await this.leftovers?.retireBeside(key, left, mine.value);
      return mine;
    }
    if (left === null) return mine;
    // Moved, not copied: the leftover goes only once the keystore holds it. If the keystore cannot take it, the session is
    // still returned (it restores) and the leftover stays for the next launch.
    if ((await this.own.save(key, left)).kind === "success") {
      this.held = left;
      await this.leftovers?.retire(key, left);
    }
    return secretStoreSuccess(left);
  }

  async save(key: string, value: string): Promise<SecretStoreResult<void>> {
    const saved = await this.own.save(key, value);
    if (saved.kind === "success") {
      this.held = value;
      await this.leftovers?.retire(key, value);
    }
    return saved;
  }

  async clear(key: string): Promise<SecretStoreResult<void>> {
    const mine = await this.own.clear(key);
    // A leftover that cannot be read cannot be deleted (it may hold a session never handed back): the clear is then
    // incomplete, and the app says so (`signout:incomplete`).
    const wiped = (await this.leftovers?.retire(key, this.held)) ?? "wiped";
    if (mine.kind === "success") this.held = null;
    return mine.kind === "success" && wiped === "wiped"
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
  options: SessionStoreOptions = {},
): SecretStore {
  const { timeoutMs = NATIVE_TIMEOUT_MS, onOrphan = null } = options;
  // The crypto-file ports are looked for when a decision first needs them, at most once, and a thunk that throws is no
  // ports: a module that cannot load loses this backend, never the app. A probe that fails decides nothing and never asks.
  let ports: CryptoFilePorts | null | undefined;
  const cryptoFile = (): CryptoFilePorts | null => {
    if (ports === undefined) {
      try {
        ports = options.cryptoFile?.() ?? null;
      } catch {
        ports = null;
      }
    }
    return ports;
  };
  // `legacy` is the key-value store whose old blob the backend removes when it is the one holding the session. As the
  // keystore's leftovers it must NOT be given: that blob is then the keystore's own.
  const cryptoFileStore = (
    legacy: KeyValueStore | null,
  ): CryptoFileSessionStore | null => {
    const found = cryptoFile();
    return found === null
      ? null
      : new CryptoFileSessionStore(found.crypto, found.files, legacy);
  };
  // A crypto-file record an earlier launch left, seen from a launch that uses another store. The ONLY place `discard` (the
  // forced wipe of a record that cannot be read) is used: the active crypto-file store never calls it.
  const leftovers = (): CryptoFileLeftovers | null => {
    const backend = cryptoFileStore(null);
    return backend === null ? null : new CryptoFileLeftovers(backend, onOrphan);
  };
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
      return new FallbackSessionStore(kv, leftovers());
    }
    if (status === "unavailable") {
      // The native module (`doAvailable`) reports a keystore that is PRESENT but not accepted (a software or unknown level)
      // as status `unavailable` with that level; only a keystore that is not there at all is `unavailable` with level
      // `none` (NotSupportedError on the stick). So the level decides: `none` is the crypto-file backend, anything else is a
      // refusal and keeps nothing (the crypto-file backend's weaker threat model was accepted for a keystore that cannot be
      // used, not for one that is refused).
      trace("keystore:unavailable", refusal(level));
      return level === "none"
        ? unavailable()
        : new FallbackSessionStore(kv, leftovers());
    }
    const usable =
      status === "ok" &&
      (level === "tee" || (level === "software" && ACCEPT_SOFTWARE_KEYSTORE));
    if (!usable) {
      // Present and working, at a level this app refuses: the session stays in memory.
      trace("keystore:unavailable", refusal(level));
      return new FallbackSessionStore(kv, leftovers());
    }
    trace("keystore:ok", level === "tee" ? "tee" : "software");
    return new NativeStore(new KeystoreSessionStore(calls, kv), leftovers());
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
