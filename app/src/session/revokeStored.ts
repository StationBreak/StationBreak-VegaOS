// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { MediaServer, StoredSession } from "@stationbreak/core";

/**
 * Signs out a stored session the app does not hold: the client must confirm it with the server (the same gates as a
 * restore: the address it is stored for, its server ID, `Users/Me`) before it can send its token anywhere, then the server
 * is asked to forget it. Best effort: it never throws, and if the server cannot be reached the token stays valid there.
 * The ONE copy, used by `SessionService` (a session a save replaced or a clear removed) and by the composition root's
 * orphan hook (a crypto-file session found beside another one, design §4b), so the two cannot drift apart.
 */
export async function revokeStoredSession(
  server: Pick<MediaServer, "resume" | "revoke">,
  stored: StoredSession,
): Promise<void> {
  try {
    const resumed = await server.resume(stored);
    if (resumed.kind === "ok") await server.revoke(resumed.value);
  } catch {
    // Nothing else can be done with the token.
  }
}
