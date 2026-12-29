// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// A channel's day once programmes are no longer in the library (spec 26; Fire's `LostRepair`): only their blocks change.
import { isAirable } from "../../model/schedule";
import type { ScheduleBlock } from "../../model/schedule";
import type { CanonicalId, ScheduleItem } from "../../model/types";
import { composedDay } from "../../scheduler/dayTail";
import type { ChannelDay } from "./channelDays";
import { gapFill } from "./gapFill";

/**
 * [day] with each block of an item in [gone], from the one on air at [atMs] to the day's end, filled from the rest of the
 * day's pool; what no programme fits is a slate. A block not yet on air whose item has one of `successors` (the same
 * programme under a new id, admitted to this channel) airs that in its place, from the same point of its media. Every
 * other block stays where it is. [day] itself when nothing of it is gone.
 */
export function lostRepairedDay(
  day: ChannelDay,
  atMs: bigint,
  gone: ReadonlySet<CanonicalId>,
  successors: ReadonlyMap<CanonicalId, ScheduleItem> = new Map(),
): ChannelDay {
  // Asked first: reading `day.day` lays out a day restored from disk.
  if (day.hidden !== null || !day.pool.some((item) => gone.has(item.id))) {
    return day;
  }
  const { blocks, startMs, endMs } = day.day;
  const pool = day.pool.filter((item) => !gone.has(item.id));
  let changed = false;
  const came = new Set<ScheduleItem>();
  const fixed = blocks.flatMap((block): ScheduleBlock[] => {
    const content = block.content;
    if (
      block.endMs <= atMs ||
      content.kind !== "Program" ||
      !gone.has(content.itemId)
    ) {
      return [block];
    }
    changed = true;
    const successor =
      block.startMs > atMs ? successors.get(content.itemId) : undefined;
    if (successor !== undefined) {
      came.add(successor);
      return [{ ...block, content: { ...content, itemId: successor.id } }];
    }
    const pieces = gapFill(
      day.channel.id,
      pool,
      block.startMs,
      block.endMs,
      (item) => isAirable(day.settings, item.runtimeMs, item.kind),
    );
    const out: ScheduleBlock[] = pieces.map((piece) => ({
      startMs: piece.startMs,
      endMs: piece.endMs,
      content: {
        kind: "Program",
        itemId: piece.item.id,
        mediaStartOffsetMs: 0n,
      },
    }));
    const filledTo = pieces[pieces.length - 1]?.endMs ?? block.startMs;
    if (filledTo < block.endMs) {
      out.push({
        startMs: filledTo,
        endMs: block.endMs,
        content: { kind: "Slate" },
      });
    }
    return out;
  });
  if (!changed) return day;
  const held = new Set(pool.map((item) => item.id));
  const next = [...pool, ...[...came].filter((item) => !held.has(item.id))];
  return {
    ...day,
    pool: next,
    day: composedDay(day.n, startMs, endMs, fixed, next),
  };
}
