// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// A channel's day on air once a library is removed (spec 26; Fire's `KeptWindow`, `RepairSeam` and `RepairedDay`): what airs
// now is kept, and the rest of the day is laid out again without the removed items.
import { TITLE_KEEPS_NONE } from "../../model/schedule";
import type { ScheduleBlock } from "../../model/schedule";
import type { CanonicalId } from "../../model/types";
import { composedDay, layoutTail } from "../../scheduler/dayTail";
import type { ChannelDay } from "./channelDays";

/** The kept window starts on the half hour at or before the change (Fire `KEPT_STEP_MS`). */
const KEPT_STEP_MS = 30n * 60n * 1000n;

/**
 * [day] as it stands after the items in [gone] leave the library at [atMs]. From the half hour to the end of the block on
 * air (the pin) it airs what it did, a removed programme included; after the pin the scheduler lays out the day's pool
 * without [gone], leaving out what already aired. The past before the half hour is a slate, as Fire's. [day] itself when
 * nothing of it is gone, or it is not on air at [atMs].
 */
export function repairedDay(
  day: ChannelDay,
  atMs: bigint,
  gone: ReadonlySet<CanonicalId>,
): ChannelDay {
  // Asked first: reading `day.day` lays out a day restored from disk.
  if (day.hidden !== null || !day.pool.some((item) => gone.has(item.id))) {
    return day;
  }
  const { blocks, startMs, endMs } = day.day;
  const pin = blocks.find((b) => atMs >= b.startMs && atMs < b.endMs);
  if (pin === undefined) return day;

  const halfHour = atMs - (atMs % KEPT_STEP_MS);
  const from = halfHour > startMs ? halfHour : startMs;
  const kept = blocks
    .filter((b) => b.endMs > from && b.startMs < pin.endMs)
    .map((b) => (b.startMs < from ? cut(b, from) : b));

  const aired = new Set<CanonicalId>();
  for (const b of blocks) {
    if (b.startMs < from && b.content.kind === "Program") {
      aired.add(b.content.itemId);
    }
  }
  for (const b of kept) {
    if (b.content.kind === "Program") aired.add(b.content.itemId);
  }
  // Only a day that spreads its end reads what aired, with when it ended.
  const items = new Map(day.pool.map((item) => [item.id, item]));
  const spreads = day.settings.leftover === "Spread";
  const past = spreads
    ? [...blocks.filter((b) => b.endMs <= from), ...kept].flatMap((b) => {
        const item =
          b.content.kind === "Program"
            ? items.get(b.content.itemId)
            : undefined;
        return item === undefined ? [] : [{ item, endMs: b.endMs }];
      })
    : [];

  const pool = day.pool.filter((item) => !gone.has(item.id));
  let tail: readonly ScheduleBlock[] =
    pin.endMs >= endMs
      ? []
      : layoutTail(
          day.settings,
          pool,
          day.n,
          day.films,
          day.weights,
          pin.endMs,
          aired,
          past,
          day.keeps ?? TITLE_KEEPS_NONE,
        );
  // A break on air at the pin and a tail that opens with one are one break (Fire `RepairSeam`).
  const last = kept[kept.length - 1];
  if (
    spreads &&
    last.content.kind === "Break" &&
    tail[0]?.content.kind === "Break" &&
    tail.some((b) => b.content.kind === "Program")
  ) {
    kept[kept.length - 1] = { ...last, endMs: tail[0].endMs };
    tail = tail.slice(1);
  }
  const before: ScheduleBlock[] =
    from > startMs
      ? [{ startMs, endMs: from, content: { kind: "Slate" } }]
      : [];
  return {
    ...day,
    pool,
    day: composedDay(
      day.n,
      startMs,
      endMs,
      [...before, ...kept, ...tail],
      pool,
    ),
  };
}

// [block] from [fromMs] on: a programme starts that much further into its media.
function cut(block: ScheduleBlock, fromMs: bigint): ScheduleBlock {
  const content = block.content;
  return {
    startMs: fromMs,
    endMs: block.endMs,
    content:
      content.kind === "Program"
        ? {
            ...content,
            mediaStartOffsetMs:
              content.mediaStartOffsetMs + (fromMs - block.startMs),
          }
        : content,
  };
}
