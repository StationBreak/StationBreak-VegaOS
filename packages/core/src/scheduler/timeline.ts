// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `Timeline` object of `Day.kt`: the day's layout, step by step. Pure functions of their inputs.
 */

import type { CanonicalId, ScheduleItem } from "../model/types";
import { scheduleItemGroupId } from "../model/types";
import {
  epochMs,
  gridMs,
  offsetMs,
  programContent,
  SLATE,
} from "../model/schedule";
import type { ScheduleBlock, SchedulerSettings } from "../model/schedule";
import { floorDiv, floorMod } from "../primitives/epochs";
import type { GroupRules } from "./groupRules";
import { groupId } from "./groupRules";
import type { PastAiring } from "./pastAiring";
import { cycle as runsCycle } from "./runs";
import { spread } from "./spread";
import type { Run } from "./runs";

/** The laid-out blocks, how many runs the regular layout started, and where each of those runs ended. */
export interface Layout {
  readonly blocks: readonly ScheduleBlock[];
  readonly runsStarted: number;
  readonly runEnds: readonly bigint[];
}

/** A run's slot: its runtime, rounded up to a whole number of grid slots when aligned. */
export function slotMs(settings: SchedulerSettings, run: Run): bigint {
  return settings.alignToGrid
    ? floorDiv(run.runtimeMs + gridMs(settings) - 1n, gridMs(settings)) *
        gridMs(settings)
    : run.runtimeMs;
}

/** One cycle of the pool's runs, without the runs whose slot is longer than the epoch. */
export function cycle(
  settings: SchedulerSettings,
  pool: readonly ScheduleItem[],
  seedN: bigint,
  groups: GroupRules,
): readonly Run[] {
  return runsCycle(settings, pool, seedN, groups).filter(
    (run) => slotMs(settings, run) <= epochMs(settings),
  );
}

/**
 * The run a day starts at. `shuffle` and `curated` start at run 0, because each day has its own seed. The other modes
 * start at the run of the channel's continuous playout (the cycle repeated forever, each run taking its slot, from the
 * origin `-offsetMs`) that contains [dayStart]: with the prefix sums `Q[0] = 0 < ... < Q[B] = C` of the slots and
 * `pos = floorMod(dayStart + offsetMs, C)`, the largest `j` with `Q[j] <= pos`, found by binary search.
 */
export function startRun(
  settings: SchedulerSettings,
  cycle: readonly Run[],
  dayStart: bigint,
): number {
  if (
    settings.orderingMode === "shuffle" ||
    settings.orderingMode === "curated"
  ) {
    return 0;
  }
  let total = 0n;
  for (const run of cycle) total += slotMs(settings, run);
  return startRunAt(
    settings,
    cycle,
    floorMod(dayStart + offsetMs(settings), total),
  );
}

/** The largest run `j` of [cycle] whose start `Q[j]` (the slots before it added up) is at most [pos]. */
export function startRunAt(
  settings: SchedulerSettings,
  cycle: readonly Run[],
  pos: bigint,
): number {
  const prefix = new Array<bigint>(cycle.length + 1);
  prefix[0] = 0n;
  for (let i = 0; i < cycle.length; i++) {
    prefix[i + 1] = prefix[i] + slotMs(settings, cycle[i]);
  }
  // The largest j in [0, B - 1] with prefix[j] <= pos. prefix[0] = 0 <= pos always holds.
  let low = 0;
  let high = cycle.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >>> 1;
    if (prefix[mid] <= pos) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** The first grid mark at or after [t] when aligned, else [t]. */
export function startAtOrAfter(settings: SchedulerSettings, t: bigint): bigint {
  return settings.alignToGrid
    ? t + floorMod(-(t + offsetMs(settings)), gridMs(settings))
    : t;
}

/**
 * Lays the day out: runs from [startRun] at [dayStart], each at the first grid mark at or after the previous run's
 * end when aligned. When the next run would end after [dayEnd], the end of the day is planned by [fillEnd]
 * (`Gather`) or by [spread] (`Spread`), which also reads [pastAirings]: what aired before [dayStart] in a repair's
 * tail, empty for a whole day.
 */
export function layout(
  settings: SchedulerSettings,
  cycle: readonly Run[],
  startRun: number,
  dayStart: bigint,
  dayEnd: bigint,
  groups: GroupRules,
  pastAirings: readonly PastAiring[] = [],
  halfFill = false,
): Layout {
  const blocks: ScheduleBlock[] = [];
  const runEnds: bigint[] = [];
  const spreads = settings.leftover === "Spread";
  const aired: PastAiring[] = [];
  // Plain loops, not push(...): these lists can be long enough to pass Hermes' argument limit.
  if (spreads) for (const airing of pastAirings) aired.push(airing);
  let cursor = dayStart;
  let index = startRun;
  let started = 0;
  let unstarted = -1;
  while (cursor < dayEnd) {
    const run = cycle[index];
    const runStart = startAtOrAfter(settings, cursor);
    if (runStart + run.runtimeMs > dayEnd) {
      unstarted = index;
      break;
    }
    if (runStart > cursor) blocks.push(slate(cursor, runStart));
    cursor = runStart;
    for (const item of run.items) {
      blocks.push(program(cursor, cursor + item.runtimeMs, item.id));
      cursor += item.runtimeMs;
      if (spreads) aired.push({ item, endMs: cursor });
    }
    runEnds.push(cursor);
    started++;
    index = (index + 1) % cycle.length;
  }
  if (spreads) {
    const spreadBlocks = spreadEnd(
      settings,
      cycle,
      unstarted,
      blocks,
      runEnds,
      aired,
      groups,
      dayStart,
      dayEnd,
      halfFill,
    );
    return { blocks: spreadBlocks, runsStarted: started, runEnds };
  }
  if (unstarted >= 0) {
    const filled = fillEnd(
      settings,
      cycle,
      unstarted,
      cursor,
      dayEnd,
      groups,
      halfFill,
    );
    for (const block of filled) blocks.push(block);
    cursor = filled.length > 0 ? filled[filled.length - 1].endMs : cursor;
  }
  if (cursor < dayEnd) blocks.push(slate(cursor, dayEnd));
  return { blocks, runsStarted: started, runEnds };
}

// Version 6: the fill starts half a list away from the run that did not fit, so what it places is far from where the
// walk reaches it.
function fillStart(first: number, items: number, halfFill: boolean): number {
  return halfFill ? (first + Math.floor(items / 2)) % items : first;
}

/**
 * [spread] over the visit of the planned end: from the first item of the run that did not fit ([unstarted]), the
 * cycle's items, wrapping in `shuffle` and `curated` and stopping at the cycle's end in the other modes; no visit
 * when every run fitted.
 */
function spreadEnd(
  settings: SchedulerSettings,
  cycle: readonly Run[],
  unstarted: number,
  regular: readonly ScheduleBlock[],
  runEnds: readonly bigint[],
  aired: readonly PastAiring[],
  groups: GroupRules,
  dayStart: bigint,
  dayEnd: bigint,
  halfFill: boolean,
): readonly ScheduleBlock[] {
  const items: ScheduleItem[] = [];
  for (const run of cycle) for (const item of run.items) items.push(item);
  let itemsBefore = 0;
  for (let index = 0; index < unstarted; index++) {
    itemsBefore += cycle[index].items.length;
  }
  const firstItem =
    unstarted < 0 ? 0 : fillStart(itemsBefore, items.length, halfFill);
  const wraps =
    settings.orderingMode === "shuffle" || settings.orderingMode === "curated";
  let visit: readonly ScheduleItem[];
  if (unstarted < 0) {
    visit = [];
  } else if (wraps) {
    visit = items.map((_item, i) => items[(firstItem + i) % items.length]);
  } else {
    visit = items.slice(firstItem);
  }
  return spread(
    settings,
    regular,
    runEnds,
    visit,
    firstItem,
    aired,
    groups,
    dayStart,
    dayEnd,
  );
}

/**
 * The planned end of the day (single pass). Starting at the first item of the run that would not fit ([unstarted]),
 * visits at most N items of the cycle. `shuffle` and `curated` wrap; the other modes stop at the cycle's end, so an
 * earlier episode is never replayed after a later one. Each item starts at the end of the previous block, moved to
 * the next grid mark when aligned, and is placed when its start plus its runtime is no later than [dayEnd]. For the
 * other modes, once an item of a group has been passed over no later item of that group is eligible.
 */
function fillEnd(
  settings: SchedulerSettings,
  cycle: readonly Run[],
  unstarted: number,
  from: bigint,
  dayEnd: bigint,
  groups: GroupRules,
  halfFill: boolean,
): readonly ScheduleBlock[] {
  const items: ScheduleItem[] = [];
  for (const run of cycle) {
    for (const item of run.items) items.push(item);
  }
  let itemsBefore = 0;
  for (let index = 0; index < unstarted; index++) {
    itemsBefore += cycle[index].items.length;
  }
  const firstItem = fillStart(itemsBefore, items.length, halfFill);
  const wraps =
    settings.orderingMode === "shuffle" || settings.orderingMode === "curated";
  const visits = wraps ? items.length : items.length - firstItem;
  const rotation = settings.orderingMode === "rotation";
  const passedOver = new Set<CanonicalId>();
  const blocks: ScheduleBlock[] = [];
  let cursor = from;
  for (let visit = 0; visit < visits; visit++) {
    const item = items[(firstItem + visit) % items.length];
    const group = rotation ? groupId(groups, item) : scheduleItemGroupId(item);
    if (!wraps && passedOver.has(group)) continue;
    const start = startAtOrAfter(settings, cursor);
    if (start + item.runtimeMs <= dayEnd) {
      if (start > cursor) blocks.push(slate(cursor, start));
      blocks.push(program(start, start + item.runtimeMs, item.id));
      cursor = start + item.runtimeMs;
    } else if (!wraps) {
      passedOver.add(group);
    }
  }
  return blocks;
}

function slate(startMs: bigint, endMs: bigint): ScheduleBlock {
  return { startMs, endMs, content: SLATE };
}

function program(
  startMs: bigint,
  endMs: bigint,
  itemId: CanonicalId,
): ScheduleBlock {
  return { startMs, endMs, content: programContent(itemId) };
}
