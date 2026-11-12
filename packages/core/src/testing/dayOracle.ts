// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  epochMs,
  gridMs,
  offsetMs,
  SLATE,
  programContent,
  type SchedulerSettings,
  type ScheduleBlock,
} from "../model/schedule";
import {
  scheduleItemGroupId,
  type CanonicalId,
  type ScheduleItem,
} from "../model/types";
import { build as buildEpochPool } from "../scheduler/epochPool";
import { epochStart, seedN as epochSeedN } from "../scheduler/epochs";
import { cycle as runsCycle, type Run } from "../scheduler/runs";
import { noGroups } from "./schedulerSupport";

// A port of DayOracle.kt (a test file in the reference). A slow, plain second statement of spec 08, Unit 3, for the
// tests to compare `buildDay` with. It shares only the pool, the orderings and run formation with the code under test
// (they have their own vectors). Everything from the left-out runs on is written again here in the most direct way:
// linear scans, no prefix array, no binary search, and the end of the day as "first fit, repeat" over the visit list
// instead of a single pass.

export function blocks(
  settings: SchedulerSettings,
  items: readonly ScheduleItem[],
  n: bigint,
): ScheduleBlock[] {
  const dayStart = epochStart(settings, n);
  const dayEnd = dayStart + epochMs(settings);
  const pool = buildEpochPool(settings, items, n);
  const theCycle = cycle(settings, pool, epochSeedN(settings.seed, n));
  if (theCycle.length === 0) {
    return [{ startMs: dayStart, endMs: dayEnd, content: SLATE }];
  }

  const shuffle = settings.orderingMode === "shuffle";
  const first = shuffle ? 0 : continuousRun(settings, theCycle, dayStart);
  const regular = regularRuns(settings, theCycle, first, dayStart, dayEnd);
  const out: ScheduleBlock[] = [...regular.blocks];
  let cursor = out.length === 0 ? dayStart : out[out.length - 1].endMs;
  // The end of the day: first fit, repeat, over the visit list, starting at the first item of the unstarted run.
  const flat = theCycle.flatMap((it) => [...it.items]);
  const firstItem = theCycle
    .slice(0, regular.nextRun)
    .reduce((sum, it) => sum + it.items.length, 0);
  let candidates: ScheduleItem[] = shuffle
    ? Array.from(
        { length: flat.length },
        (_, it) => flat[(firstItem + it) % flat.length],
      )
    : flat.slice(firstItem);
  // Only the modes with the group rule remember the groups they passed over.
  const blocked: Set<CanonicalId> | null = shuffle ? null : new Set();
  while (cursor < dayEnd) {
    const at = firstFit(settings, candidates, blocked, cursor, dayEnd);
    if (at < 0) break;
    const item = candidates[at];
    const start = markAtOrAfter(settings, cursor);
    if (start > cursor) {
      out.push({ startMs: cursor, endMs: start, content: SLATE });
    }
    out.push({
      startMs: start,
      endMs: start + item.runtimeMs,
      content: programContent(item.id),
    });
    cursor = start + item.runtimeMs;
    candidates = candidates.slice(at + 1);
  }
  if (cursor < dayEnd) {
    out.push({ startMs: cursor, endMs: dayEnd, content: SLATE });
  }
  return out;
}

/** One cycle of runs without the runs whose slot is longer than the epoch, judged by the oracle's own slots. */
export function cycle(
  settings: SchedulerSettings,
  pool: readonly ScheduleItem[],
  seedN: bigint,
): Run[] {
  return runsCycle(settings, pool, seedN, noGroups()).filter(
    (it) => slot(settings, it) <= epochMs(settings),
  );
}

interface Regular {
  readonly blocks: ScheduleBlock[];
  readonly nextRun: number;
}

function regularRuns(
  settings: SchedulerSettings,
  theCycle: readonly Run[],
  first: number,
  dayStart: bigint,
  dayEnd: bigint,
): Regular {
  const out: ScheduleBlock[] = [];
  let cursor = dayStart;
  let runIndex = first;
  for (;;) {
    const run = theCycle[runIndex];
    const start = markAtOrAfter(settings, cursor);
    if (start + run.runtimeMs > dayEnd)
      return { blocks: out, nextRun: runIndex };
    if (start > cursor) {
      out.push({ startMs: cursor, endMs: start, content: SLATE });
    }
    cursor = start;
    for (const item of run.items) {
      out.push({
        startMs: cursor,
        endMs: cursor + item.runtimeMs,
        content: programContent(item.id),
      });
      cursor += item.runtimeMs;
    }
    runIndex = (runIndex + 1) % theCycle.length;
  }
}

/**
 * The index of the first candidate that is eligible and fits now, or -1. Every candidate before it was passed over,
 * and that blocks its group for the later ones (the group rule; `blocked` is null for shuffle), including later ones in
 * this same scan.
 */
function firstFit(
  settings: SchedulerSettings,
  candidates: readonly ScheduleItem[],
  blocked: Set<CanonicalId> | null,
  cursor: bigint,
  dayEnd: bigint,
): number {
  const start = markAtOrAfter(settings, cursor);
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const group = scheduleItemGroupId(candidate);
    const eligible = blocked === null || !blocked.has(group);
    if (eligible && start + candidate.runtimeMs <= dayEnd) return i;
    if (blocked !== null) blocked.add(group);
  }
  return -1;
}

export function slot(settings: SchedulerSettings, run: Run): bigint {
  if (!settings.alignToGrid) return run.runtimeMs;
  let slots = 0n;
  while (slots * gridMs(settings) < run.runtimeMs) slots++;
  return slots * gridMs(settings);
}

/** The run of the continuous playout that contains `dayStart`: the last run whose slot begins at or before pos. */
export function continuousRun(
  settings: SchedulerSettings,
  theCycle: readonly Run[],
  dayStart: bigint,
): number {
  const total = theCycle.reduce((sum, it) => sum + slot(settings, it), 0n);
  const pos = (((dayStart + offsetMs(settings)) % total) + total) % total;
  let begin = 0n;
  let found = 0;
  for (let i = 0; i < theCycle.length; i++) {
    if (begin <= pos) found = i;
    begin += slot(settings, theCycle[i]);
  }
  return found;
}

export function markAtOrAfter(settings: SchedulerSettings, t: bigint): bigint {
  if (!settings.alignToGrid) return t;
  const grid = gridMs(settings);
  const remainder = (((t + offsetMs(settings)) % grid) + grid) % grid;
  return remainder === 0n ? t : t + grid - remainder;
}
