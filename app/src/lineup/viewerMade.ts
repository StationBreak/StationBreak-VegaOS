// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { createLineup, isViewerMade, type Lineup } from "@stationbreak/core";

/**
 * `lineup` with the viewer's own channels as `stored` has them. Only the channel builder makes, rewrites or deletes one, and
 * it writes to the store first, so a plan made before that must not undo it: a viewer's channel the store no longer has is
 * dropped, one it has keeps the store's rules (and `lineup`'s state and number), and one `lineup` lacks is added. A retired
 * starter a plan has just turned into the viewer's is kept: the store still has its ID.
 */
export function withViewerMadeOf(lineup: Lineup, stored: Lineup): Lineup {
  const held = new Map(stored.channels.map((c) => [c.id.value, c]));
  const ids = new Set(lineup.channels.map((c) => c.id.value));
  return createLineup({
    ...lineup,
    channels: [
      ...lineup.channels.flatMap((c) => {
        if (!isViewerMade(c)) return [c];
        const kept = held.get(c.id.value);
        if (kept === undefined) return [];
        return [isViewerMade(kept) ? { ...c, source: kept.source } : c];
      }),
      ...stored.channels.filter((c) => isViewerMade(c) && !ids.has(c.id.value)),
    ],
  });
}
