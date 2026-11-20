// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { ModelError } from "./types";
import { serverId, userId } from "./ids";
import { AccessToken } from "./secrets";
import { decodeStoredAddress, encodeStoredAddress } from "./serverAddress";
import { StoredSession } from "./session";

// The one text form of a `StoredSession` (reference `SessionRepository.Blob`, version 1), for the secret store only
// (issue #60, docs/design/secret-store.md §3). The text holds the token: it goes to the secret store and nowhere else.
//
// `encodeStoredSession` is the single place outside the Jellyfin request code that reads `token.reveal()`; the app's
// `revealScan.test.ts` enforces that. Never `JSON.stringify` a `Session` or a `StoredSession` instead: their `toJSON`
// redacts, so the result would be useless, and a future change to that would be a leak.
//
// No acknowledgement field: a session that needs a cleartext yes is never stored (design §3), so a restored session
// always has none.

export const STORED_SESSION_FORMAT_VERSION = 1;

/** The stored text of `stored`. Throws for a session that carries a cleartext acknowledgement: those are never stored. */
export function encodeStoredSession(stored: StoredSession): string {
  if (stored.acknowledgement !== null) {
    throw new ModelError(
      "A session with a cleartext acknowledgement is never stored",
    );
  }
  return JSON.stringify({
    version: STORED_SESSION_FORMAT_VERSION,
    userId: stored.userId.value,
    token: stored.token.reveal(),
    serverId: stored.serverId.value,
    address: encodeStoredAddress(stored.address),
  });
}

/**
 * The session in `text`, or null for anything this version did not write: not JSON, another version, or any field the
 * typed constructors refuse (the same rules as a value from a server). Never throws, and never says why: the reason
 * could name a part of the text.
 */
export function decodeStoredSession(text: string): StoredSession | null {
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }
    const record = value as Readonly<Record<string, unknown>>;
    if (record.version !== STORED_SESSION_FORMAT_VERSION) return null;
    const { userId: user, token, serverId: server } = record;
    if (
      typeof user !== "string" ||
      typeof token !== "string" ||
      typeof server !== "string"
    ) {
      return null;
    }
    return new StoredSession(
      userId(user),
      new AccessToken(token),
      serverId(server),
      decodeStoredAddress(record.address),
      null,
    );
  } catch {
    return null;
  }
}
