// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { checkCleartext } from "../model/cleartextGate";
import {
  serverAddressesEqual,
  type ServerAddress,
} from "../model/serverAddress";
import type { Session, StoredSession } from "../model/session";
import {
  decodeStoredSession,
  encodeStoredSession,
} from "../model/storedSessionCodec";
import type { MediaServer } from "./mediaServer";
import type { MediaServerError } from "./mediaServerError";
import { isSecretStoreSuccess, type SecretStore } from "./secretStore";

/** Whether a [SessionRepository.save] reached the store, failed there, or was not attempted. */
export type PersistOutcome = "saved" | "notSaved" | "skipped";

export interface SaveResult {
  readonly outcome: PersistOutcome;
  /**
   * The stored session this save may have replaced, when it held another token: after any attempt to write, whether
   * the write succeeded or not (a failed write can still have removed the old blob: a store that keeps nothing, a key
   * fault, a new key whose write then failed). Null when nothing was attempted.
   */
  readonly previous: StoredSession | null;
  /**
   * True when the stored session was to be removed (this one may not be stored, or could not be written over it) and
   * the removal failed: the older blob may still be there for the next launch. The caller revokes `previous` anyway.
   */
  readonly removalFailed: boolean;
}

export interface ClearResult {
  /**
   * The stored session the clear removed: read from the store, or, when it can no longer be read (a key fault already
   * deleted it), the last one this repository read or wrote.
   */
  readonly previous: StoredSession | null;
  /**
   * False when the store could not remove it, or when what it removed could not be read and nothing is known of it: a record
   * that parses but cannot be opened is wiped, but it may hold a token nobody could revoke, so the clear is incomplete
   * (once: the next clear finds the store empty and says complete).
   */
  readonly cleared: boolean;
}

/** What [SessionRepository.restore] found. */
export type RestoreOutcome =
  /** A stored session the server confirmed. */
  | { readonly kind: "Restored"; readonly session: Session }
  /** No usable session: none stored, the store can't answer now, or the stored one was unreadable (and cleared). */
  | { readonly kind: "SignedOut" }
  /** The server refused the stored session (`ServerMismatch` or `SessionExpired`); it was cleared. */
  | { readonly kind: "Rejected"; readonly error: MediaServerError }
  /** The server couldn't be asked, or can't be used now (offline, timeout...). The stored session is untouched. */
  | { readonly kind: "Unavailable"; readonly error: MediaServerError };

/**
 * Persists the one stored session under [SESSION_KEY] (reference `SessionRepository`, docs/design/secret-store.md §3).
 *
 * It holds no session (the app's `SessionHolder` does). Every store call runs on one chain, so calls never interleave;
 * the chain is held only across store calls, never across the server's `resume`. A write or a clear runs only if the
 * caller's `stillWanted()` is true at that moment, inside the chain, so a sign-out or a newer attempt that happened
 * while the call waited is never undone by it.
 *
 * The stored session is cleared only on: an unreadable blob or another format version, `ServerMismatch`,
 * `SessionExpired`, and `clear`. A store that fails to load never clears. A session that needs a cleartext yes is
 * never stored.
 */
export class SessionRepository {
  static readonly SESSION_KEY = "session";

  private chain: Promise<unknown> = Promise.resolve();

  // The stored session as this repository last read or wrote it: what a failed read can no longer tell, so a caller
  // can still revoke a session whose blob a fault removed. Null once cleared or found empty.
  private known: StoredSession | null = null;

  constructor(
    private readonly store: SecretStore,
    private readonly server: Pick<MediaServer, "resume">,
  ) {}

  async save(
    session: Session,
    stillWanted: () => boolean,
  ): Promise<SaveResult> {
    return this.exclusive(async () => {
      const { stored: previous, readable } = await this.read();
      if (!stillWanted()) {
        return { outcome: "skipped", previous: null, removalFailed: false };
      }
      const replaced =
        previous !== null && !previous.token.equals(session.token)
          ? previous
          : null;
      if (!storable(session)) {
        // A wanted session that may not be stored (it needs a cleartext yes) still replaces the stored one: nothing
        // must restore the older session after this sign-in, so it is removed and handed back to be revoked.
        const removed = await this.removeBlob();
        return {
          outcome: "skipped",
          previous: replaced,
          removalFailed: !removed,
        };
      }
      if (await this.write(session.toStored())) {
        return { outcome: "saved", previous: replaced, removalFailed: false };
      }
      // Not written: an older session of another token must not come back at the next launch either, so it is
      // removed (best effort) and handed back to be revoked. One with this token is left: it is this session. When
      // the store could not even be read and nothing is known, what is stored is unknown, so it is removed too (a
      // blob of this token cannot be lost that way: this repository would know it).
      const unknownBlob = !readable && previous === null;
      const mustRemove = replaced !== null || unknownBlob;
      const removed = mustRemove ? await this.removeBlob() : true;
      return {
        outcome: "notSaved",
        previous: replaced,
        removalFailed: !removed,
      };
    });
  }

  async restore(stillWanted: () => boolean): Promise<RestoreOutcome> {
    const loaded = await this.exclusive(async () => {
      const result = await this.store.load(SessionRepository.SESSION_KEY);
      if (!isSecretStoreSuccess(result)) return null;
      if (result.value === null) {
        this.known = null;
        return null;
      }
      const stored = decodeStoredSession(result.value);
      // An undecodable blob that stays in place (a superseded restore leaves it) says nothing new about what is known.
      if (stored !== null) this.known = stored;
      // An authenticated payload that does not decode is a blob fault.
      if (stored === null && stillWanted()) await this.removeBlob();
      return stored;
    });
    if (loaded === null) return { kind: "SignedOut" };

    const resumed = await this.server.resume(loaded);
    if (resumed.kind === "ok") {
      const session = resumed.value;
      if (
        !serverAddressesEqual(session.address, loaded.address) &&
        storable(session)
      ) {
        await this.exclusive(async () => {
          if (stillWanted()) await this.write(session.toStored());
        });
      }
      return { kind: "Restored", session };
    }
    const error = resumed.error;
    if (error.kind === "SessionExpired" || error.kind === "ServerMismatch") {
      await this.exclusive(async () => {
        if (stillWanted()) await this.removeBlob();
      });
      return { kind: "Rejected", error };
    }
    return { kind: "Unavailable", error };
  }

  /** Removes the stored session, unguarded, on the chain. Returns what it removed, so the caller can revoke it. */
  clear(): Promise<ClearResult> {
    return this.exclusive(async () => {
      const { stored: previous, readable } = await this.read();
      const removed = await this.removeBlob();
      // Unreadable and unknown: whatever was removed may hold a token that was never revoked.
      const cleared = removed && (readable || previous !== null);
      return { previous, cleared };
    });
  }

  /**
   * The stored session, or, when the store cannot be read or decoded now, the last one known (null when empty).
   * `readable` is false when the store could not be read: then whatever is stored is unknown unless `known` says.
   */
  private async read(): Promise<{
    stored: StoredSession | null;
    readable: boolean;
  }> {
    const result = await this.store.load(SessionRepository.SESSION_KEY);
    if (!isSecretStoreSuccess(result)) {
      return { stored: this.known, readable: false };
    }
    if (result.value === null) {
      this.known = null;
      return { stored: null, readable: true };
    }
    const stored = decodeStoredSession(result.value);
    if (stored !== null) this.known = stored;
    return { stored: stored ?? this.known, readable: true };
  }

  /** Writes `stored` and, when that succeeds, records it as known. */
  private async write(stored: StoredSession): Promise<boolean> {
    const result = await this.store.save(
      SessionRepository.SESSION_KEY,
      encodeStoredSession(stored),
    );
    const saved = isSecretStoreSuccess(result);
    if (saved) this.known = stored;
    return saved;
  }

  private async removeBlob(): Promise<boolean> {
    const result = await this.store.clear(SessionRepository.SESSION_KEY);
    const cleared = isSecretStoreSuccess(result);
    if (cleared) this.known = null;
    return cleared;
  }

  private exclusive<T>(action: () => Promise<T>): Promise<T> {
    const run = this.chain.then(action, action);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  // A constant: nothing about a session may reach a log through this.
  toString(): string {
    return "SessionRepository";
  }
}

/**
 * Whether a session at `address` can be stored at all: only if the address needs no cleartext yes (design §3: the yes is
 * never persisted). The sign-in screen uses this to say so before the user gives the yes.
 */
export function isStorableAddress(address: ServerAddress): boolean {
  return checkCleartext(address, null) === null;
}

/** Only a session that needs no cleartext yes is stored (design §3): the yes is never persisted. */
function storable(session: Session): boolean {
  return session.acknowledgement === null && isStorableAddress(session.address);
}
