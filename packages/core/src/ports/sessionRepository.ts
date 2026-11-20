// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { checkCleartext } from "../model/cleartextGate";
import { serverAddressesEqual } from "../model/serverAddress";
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
  /** The stored session this save replaced, when it held another token; null otherwise. */
  readonly previous: StoredSession | null;
}

export interface ClearResult {
  /** The stored session the clear removed, if one was there and readable. */
  readonly previous: StoredSession | null;
  /** False when the store could not remove it. */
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

  constructor(
    private readonly store: SecretStore,
    private readonly server: Pick<MediaServer, "resume">,
  ) {}

  async save(
    session: Session,
    stillWanted: () => boolean,
  ): Promise<SaveResult> {
    if (!storable(session)) return { outcome: "skipped", previous: null };
    return this.exclusive(async () => {
      const previous = await this.read();
      if (!stillWanted()) return { outcome: "skipped", previous: null };
      const result = await this.store.save(
        SessionRepository.SESSION_KEY,
        encodeStoredSession(session.toStored()),
      );
      if (!isSecretStoreSuccess(result)) {
        return { outcome: "notSaved", previous: null };
      }
      return {
        outcome: "saved",
        previous:
          previous !== null && !previous.token.equals(session.token)
            ? previous
            : null,
      };
    });
  }

  async restore(stillWanted: () => boolean): Promise<RestoreOutcome> {
    const loaded = await this.exclusive(async () => {
      const result = await this.store.load(SessionRepository.SESSION_KEY);
      if (!isSecretStoreSuccess(result) || result.value === null) return null;
      const stored = decodeStoredSession(result.value);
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
          if (stillWanted()) {
            await this.store.save(
              SessionRepository.SESSION_KEY,
              encodeStoredSession(session.toStored()),
            );
          }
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
      const previous = await this.read();
      const cleared = await this.removeBlob();
      return { previous, cleared };
    });
  }

  private async read(): Promise<StoredSession | null> {
    const result = await this.store.load(SessionRepository.SESSION_KEY);
    if (!isSecretStoreSuccess(result) || result.value === null) return null;
    return decodeStoredSession(result.value);
  }

  private async removeBlob(): Promise<boolean> {
    const result = await this.store.clear(SessionRepository.SESSION_KEY);
    return isSecretStoreSuccess(result);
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

/** Only a session that needs no cleartext yes is stored (design §3): the yes is never persisted. */
function storable(session: Session): boolean {
  return (
    session.acknowledgement === null &&
    checkCleartext(session.address, null) === null
  );
}
