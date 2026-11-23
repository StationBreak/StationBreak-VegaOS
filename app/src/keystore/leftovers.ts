// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { SecretStore } from "@stationbreak/core";
import { trace } from "../debugTrace";
import type { CryptoFileSessionStore } from "./cryptoFileStore";
import { decodeStoredSession } from "@stationbreak/core/src/model/storedSessionCodec";

/**
 * Revokes the session stored in `value` on its server, best effort. It never throws and never logs. Wired in the
 * composition root. It is STARTED before the record is deleted (with the token text already in hand) and NOT awaited: a
 * launch restore must not wait on a server that is slow or away (the repository runs every store call on one chain, and
 * the restore deadline is 20 seconds), and the delete does not depend on its outcome.
 */
export type OrphanHook = (value: string) => Promise<void>;

/**
 * A session an earlier launch kept in the crypto-file backend (docs/design/secret-store.md §4b), seen from a launch that
 * uses another store. The rule, so that no such session is deleted without a chance to revoke it:
 * - A record is deleted only once it has been READ in this process. A session in it that was handed back to the caller
 *   (`read` returned it) is revoked by the caller (the repository's `previous`). A session that was NOT handed back (found
 *   beside a different one, or found only at delete time) is revoked here, by `onOrphan`: the attempt starts before the
 *   record is deleted, is not awaited, and its outcome does not matter to the delete. A session equal to the one the caller
 *   holds is never revoked here: it is live.
 * - A record that cannot be read cannot be revoked, so it is deleted without being revoked and the call reports "unread": the
 *   clear (sign-out) that met it says it is incomplete, once; a save that meets it returns its own result and the wipe is only
 *   traced (`leftover:wiped-unrevoked`). The next call finds nothing and reports a clean wipe (decision, #262:
 *   an unreadable leftover must not make every sign-out incomplete forever, nor keep a token that nothing can use).
 * `SessionRepository` runs every store call on one chain, so these calls never interleave.
 */
export class CryptoFileLeftovers {
  // The keys whose record this process has read (null or a value handed back).
  private readonly read_ = new Set<string>();

  constructor(
    private readonly store: SecretStore &
      Pick<CryptoFileSessionStore, "discard">,
    private readonly onOrphan: OrphanHook | null = null,
  ) {}

  /** What the record holds (`value`, null for nothing), or null when it could not be read. Nothing is deleted by it. */
  async read(key: string): Promise<{ readonly value: string | null } | null> {
    const result = await this.store.load(key);
    if (result.kind === "failure") return null;
    this.read_.add(key);
    return { value: result.value };
  }

  /**
   * Deletes the record. If this process has not read it, it is read first: nothing -> deleted; a session -> revoked (started,
   * not awaited), then deleted, unless it is the same session as `held` (the one the caller is saving, or knows to be live:
   * revoking that would sign it out); unreadable -> deleted unrevoked and "unread" (incomplete once). "failed" when the
   * deletion fails.
   */
  async retire(
    key: string,
    held: string | null = null,
  ): Promise<"wiped" | "failed" | "unread"> {
    if (!this.read_.has(key)) {
      // One read that failed may be a hiccup (a token that could still be revoked): read once more before giving up on it.
      const found = (await this.read(key)) ?? (await this.read(key));
      if (found === null) {
        // Forced: the plain clear refuses to touch a slot it cannot read, and nothing can be revoked here. A clear reports it
        // (incomplete); a save ignores `retire`'s answer, so the wipe is traced here, in fixed words, whoever asked.
        trace("leftover:wiped-unrevoked");
        return (await this.store.discard(key)) ? "unread" : "failed";
      }
      if (
        found.value !== null &&
        !(held !== null && sameToken(found.value, held))
      ) {
        this.revoke(found.value);
      }
    }
    return this.delete(key);
  }

  /**
   * Deletes a record found beside another session (`beside`, the one the caller holds): revoked first unless it is the same
   * session (a move that left its copy), then deleted.
   */
  async retireBeside(
    key: string,
    value: string,
    beside: string,
  ): Promise<"wiped" | "failed"> {
    if (!sameToken(value, beside)) this.revoke(value);
    return this.delete(key);
  }

  private async delete(key: string): Promise<"wiped" | "failed"> {
    return (await this.store.clear(key)).kind === "success"
      ? "wiped"
      : "failed";
  }

  /** Starts the revoke attempt and does not wait for it. A synchronous throw or a rejection is nothing. */
  private revoke(value: string): void {
    if (this.onOrphan === null) return;
    try {
      Promise.resolve(this.onOrphan(value)).catch(() => undefined);
    } catch {
      // The hook threw at once: nothing else can be done with the token.
    }
  }
}

/** Whether two stored sessions hold the same token (an undecodable one is nobody's). */
function sameToken(a: string, b: string): boolean {
  const x = decodeStoredSession(a);
  const y = decodeStoredSession(b);
  return x !== null && y !== null && x.token.equals(y.token);
}
