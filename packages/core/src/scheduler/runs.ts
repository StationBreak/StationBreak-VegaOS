// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `Runs.kt`: a run is the `blockLength` group of items played back to back as one or more blocks. The
 * format calls it a run so that the word "block" means one thing, a `ScheduleBlock`.
 */

import { ModelError } from "../model/types";
import type { ScheduleItem } from "../model/types";
import { epochMs } from "../model/schedule";
import type { SchedulerSettings } from "../model/schedule";
import type { GroupRules } from "./groupRules";
import { curatedRuns } from "./curatedWalk";
import { cappedShuffle } from "./playOrders";
import {
  chronological,
  inOrder,
  randomInOrderTurns,
  rotationTurns,
  shuffle,
} from "./orderings";

/** A run: the `blockLength` group of items played back to back as one or more blocks. */
export interface Run {
  readonly items: readonly ScheduleItem[];
  /** The sum of the items' runtimes: they play back to back. */
  readonly runtimeMs: bigint;
}

/** [items] as a [Run], their runtimes summed: the Kotlin `Run(items)`. */
export function run(items: readonly ScheduleItem[]): Run {
  let runtimeMs = 0n;
  for (const item of items) runtimeMs += item.runtimeMs;
  return { items, runtimeMs };
}

/** Kotlin's `List.chunked(size)`: the items in groups of at most `size`, the last one possibly shorter. */
function chunked<T>(
  items: readonly T[],
  size: number,
): readonly (readonly T[])[] {
  const chunks: T[][] = [];
  for (let from = 0; from < items.length; from += size) {
    chunks.push(items.slice(from, from + size));
  }
  return chunks;
}

/**
 * Cuts [order], one cycle of a `shuffle` or `chronological` order, into runs of [blockLength] consecutive items,
 * counted from the cycle's first item. The last run may be shorter. Runs never span the cycle's wrap, because the
 * count starts again with each cycle.
 */
export function form(
  order: readonly ScheduleItem[],
  blockLength: number,
): readonly Run[] {
  if (blockLength < 1) {
    throw new ModelError("A run is at least one item");
  }
  return chunked(order, blockLength).map((items) => run(items));
}

/**
 * The runs of one cycle of [pool] in the settings' ordering mode. [seedN] is the epoch's seed, and only `shuffle`
 * uses it: `randomInOrder` and `rotation` key their groups with the channel seed, so their walk is the same every
 * day. For those two, one turn is one run, and `blockLength` does not apply to `rotation`
 * or `curated` (whose runs are pairs, set by `pairUpToMs`).
 */
export function cycle(
  settings: SchedulerSettings,
  pool: readonly ScheduleItem[],
  seedN: bigint,
  groups: GroupRules,
): readonly Run[] {
  switch (settings.orderingMode) {
    case "shuffle": {
      const caps = settings.caps;
      const order =
        caps === null
          ? shuffle(pool, seedN)
          : cappedShuffle(pool, seedN, caps, groups);
      return form(order, settings.blockLength);
    }

    case "chronological": {
      return form(chronological(pool), settings.blockLength);
    }

    case "randomInOrder": {
      return randomInOrderTurns(pool, settings.seed, settings.blockLength).map(
        (items) => run(items),
      );
    }

    case "rotation": {
      const caps = settings.caps;
      if (caps === null) {
        throw new ModelError("Rotation needs caps");
      }
      return rotationTurns(
        pool,
        settings.seed,
        caps,
        groups,
        epochMs(settings),
      ).map((items) => run(items));
    }

    case "inOrder": {
      return form(inOrder(pool), settings.blockLength);
    }

    case "curated": {
      return curatedRuns(pool, seedN, groups, settings);
    }
  }
}
