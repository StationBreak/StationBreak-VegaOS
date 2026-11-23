// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { SecretStore } from "@stationbreak/core";
import { decodeStoredSession } from "@stationbreak/core/src/model/storedSessionCodec";

/** How long a best-effort revoke of an orphaned session may take before the record is deleted anyway. */
export const ORPHAN_REVOKE_LIMIT_MS = 5_000;

/**
 * Revokes the session stored in `value` on its server, best effort. It never throws, never logs, and the caller treats an
 * attempt that failed like one that worked (there is nothing else to do with the token). Wired in the composition root.
 */
export type OrphanHook = (value: string) => Promise<void>;

/**
 * A session an earlier launch kept in the crypto-file backend (docs/design/secret-store.md §4b), seen from a launch that
 * uses another store. The rule, so that no such session is ever deleted without a chance to revoke it:
 * - A record is deleted only once it has been READ in this process. A session in it that was handed back to the caller
 *   (`read` returned it) is revoked by the caller (the repository's `previous`). A session that was NOT handed back (found
 *   beside a different one, or found only at delete time) is revoked here, by `onOrphan`, before it is deleted: the revoke
 *   attempt is bounded, and its outcome does not matter to the delete.
 * - A record that cannot be read is neither revoked nor deleted: the call reports it, and the next one tries again.
 * `SessionRepository` runs every store call on one chain, so these calls never interleave.
 */
export class CryptoFileLeftovers {
  // The keys whose record this process has read (null or a value handed back).
  private readonly read_ = new Set<string>();

  constructor(
    private readonly store: SecretStore,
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
   * Deletes the record. If this process has not read it, it is read first: nothing -> deleted; a session -> revoked, then
   * deleted; unreadable -> "unknown" and nothing is deleted. "failed" when the deletion itself fails.
   */
  async retire(key: string): Promise<"wiped" | "failed" | "unknown"> {
    if (!this.read_.has(key)) {
      const found = await this.read(key);
      if (found === null) return "unknown";
      if (found.value !== null) await this.revoke(found.value);
    }
    return this.delete(key);
  }

  /**
   * Deletes a record found beside another session (`beside`, the one the caller holds): revoked first unless it is the same
   * session (a move that left its copy behind), then deleted.
   */
  async retireBeside(
    key: string,
    value: string,
    beside: string,
  ): Promise<"wiped" | "failed"> {
    const same = sameToken(value, beside);
    if (!same) await this.revoke(value);
    return this.delete(key);
  }

  private async delete(key: string): Promise<"wiped" | "failed"> {
    return (await this.store.clear(key)).kind === "success"
      ? "wiped"
      : "failed";
  }

  private async revoke(value: string): Promise<void> {
    if (this.onOrphan === null) return;
    const hook = this.onOrphan;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ORPHAN_REVOKE_LIMIT_MS);
    });
    try {
      await Promise.race([
        Promise.resolve()
          .then(() => hook(value))
          .catch(() => undefined),
        limit,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Whether two stored sessions hold the same token (an undecodable one is nobody's). */
function sameToken(a: string, b: string): boolean {
  const x = decodeStoredSession(a);
  const y = decodeStoredSession(b);
  return x !== null && y !== null && x.token.equals(y.token);
}
