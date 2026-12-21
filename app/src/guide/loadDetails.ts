// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { itemId, type MediaServer, type Session } from "@stationbreak/core";
import type { LoadDetails } from "./useItemDetails";

/**
 * The guide's way to ask the signed-in server about a programme (`MediaServer.itemDetails`, which cleans the server's text before it crosses the
 * port). Null for no session, an item id that is not one, a refusal or any failure: the panel then shows what the lineup holds. Never rejects.
 */
export function loadDetailsFor(
  server: Pick<MediaServer, "itemDetails">,
  held: { current(): Session | null },
): LoadDetails {
  return async (id) => {
    const session = held.current();
    if (session === null) return null;
    try {
      const result = await server.itemDetails(session, itemId(id));
      return result.kind === "ok" ? result.value : null;
    } catch {
      return null;
    }
  };
}
