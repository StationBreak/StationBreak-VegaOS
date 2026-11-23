// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { SecretStore } from "@stationbreak/core";

/**
 * A session an earlier launch kept in the crypto-file backend (docs/design/secret-store.md §4b), seen from a launch that
 * uses another store. It is never wiped unread: a record that was not read in this process may hold a session that has not
 * been handed back for a revoke, so `wipe` does nothing until a read has succeeded (`null` or a value; a value was handed
 * to the caller, who restores it or revokes it). Until then the record stays for the next launch's read.
 */
export class CryptoFileLeftovers {
  private known = false;

  constructor(private readonly store: SecretStore) {}

  /** What the record holds (`value`, null for nothing), or null when it could not be read (nothing is wiped by it). */
  async read(key: string): Promise<{ readonly value: string | null } | null> {
    const result = await this.store.load(key);
    if (result.kind === "failure") return null;
    this.known = true;
    return { value: result.value };
  }

  /** Wipes the record if it has been read in this process; "skipped" when it has not been. */
  async wipe(key: string): Promise<"wiped" | "failed" | "skipped"> {
    if (!this.known) return "skipped";
    return (await this.store.clear(key)).kind === "success"
      ? "wiped"
      : "failed";
  }
}
