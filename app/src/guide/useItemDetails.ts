// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useEffect, useRef, useState } from "react";
import type { ItemDetails } from "@stationbreak/core";

// What the server says about the programme the focus rests on (Fire `GuideViewModel.restOn`, `DetailsCache`): after the focus has stayed on a
// programme for `DWELL_MS` its details are asked for once, and kept (the last `CACHE_CAP` of them), so coming back to a programme shows them at
// once. A move on drops what nobody waits for. Details that never come leave the panel as it was. No item id, title or text is logged.

/** How long the focus rests on a programme before its details are asked for (Fire `DWELL_MS`). */
export const DETAILS_DWELL_MS = 200;
/** How many programmes' details are kept. */
export const DETAILS_CACHE_CAP = 100;

/** Asks the server for one programme's details; null when it has none to give (an error, no session, a demo library). Never rejects. */
export type LoadDetails = (itemId: string) => Promise<ItemDetails | null>;

/**
 * The details of `itemId`, or null until they are held. `load` absent, or no `itemId` (a slate, a break), is always null. The ask waits out the
 * dwell; a held one is returned on the very render that moves the focus to it.
 */
export function useItemDetails(
  itemId: string | null,
  load: LoadDetails | undefined,
): ItemDetails | null {
  const cache = useRef(new Map<string, ItemDetails>());
  const [fetched, setFetched] = useState<{
    readonly id: string;
    readonly details: ItemDetails;
  } | null>(null);
  useEffect(() => {
    if (itemId === null || load === undefined) return undefined;
    if (cache.current.has(itemId)) return undefined;
    let current = true;
    const timer = setTimeout(() => {
      void load(itemId).then(
        (details) => {
          if (details === null) return;
          const held = cache.current;
          held.delete(itemId);
          held.set(itemId, details);
          // Oldest first out: a Map iterates in insertion order.
          while (held.size > DETAILS_CACHE_CAP) {
            const oldest = held.keys().next();
            if (oldest.done === true) break;
            held.delete(oldest.value);
          }
          if (current) setFetched({ id: itemId, details });
        },
        () => undefined,
      );
    }, DETAILS_DWELL_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [itemId, load]);
  if (itemId === null || load === undefined) return null;
  return (
    cache.current.get(itemId) ??
    (fetched?.id === itemId ? fetched.details : null)
  );
}
