// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// The fill for a block whose item has left the library (spec 26; Fire's `GapFill`): the same inputs give the same pieces
// whatever the pool's order.
import type { ChannelId } from "../../model/channelId";
import type { ScheduleItem } from "../../model/types";
import type { CanonicalId } from "../../model/types";
import { fnv1a64 } from "../../primitives/fnv1a64";
import { splitmix64 } from "../../primitives/splitmix64";

/** One programme of a fill: `item` airs from `startMs` to `endMs`, its whole runtime. */
export interface FillPiece {
  readonly item: ScheduleItem;
  readonly startMs: bigint;
  readonly endMs: bigint;
}

const ENCODER = new TextEncoder();

/**
 * Pieces for `[startMs, endMs)` of `channel`: repeatedly the longest item of `pool` that is `usable`, not yet picked and
 * fits what is left (ties by `splitmix64(base ^ fnv1a64(id))`, then id), laid end to end from the start. Stops when
 * nothing fits; the time left over is the caller's.
 */
export function gapFill(
  channel: ChannelId,
  pool: readonly ScheduleItem[],
  startMs: bigint,
  endMs: bigint,
  usable: (item: ScheduleItem) => boolean,
): readonly FillPiece[] {
  const base = splitmix64(
    BigInt.asUintN(64, fnv1a64(ENCODER.encode(channel.value)) + startMs),
  );
  const ranked = pool
    .filter(usable)
    .map((item) => ({
      item,
      key: splitmix64(base ^ fnv1a64(ENCODER.encode(item.id))),
    }))
    .sort(
      (a, b) =>
        compare(b.item.runtimeMs, a.item.runtimeMs) ||
        compare(a.key, b.key) ||
        compare(a.item.id, b.item.id),
    );
  const used = new Set<CanonicalId>();
  const pieces: FillPiece[] = [];
  let cursor = startMs;
  for (;;) {
    const next = ranked.find(
      ({ item }) => !used.has(item.id) && item.runtimeMs <= endMs - cursor,
    )?.item;
    if (next === undefined) return pieces;
    used.add(next.id);
    pieces.push({
      item: next,
      startMs: cursor,
      endMs: cursor + next.runtimeMs,
    });
    cursor += next.runtimeMs;
  }
}

function compare<T extends bigint | string>(a: T, b: T): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
