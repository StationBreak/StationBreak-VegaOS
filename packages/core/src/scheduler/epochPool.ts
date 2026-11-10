// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `EpochPool.kt`: which items count for epoch `n` (spec 08, Unit 1), and the day's pool after the trim
 * window.
 */

import { ModelError } from "../model/types";
import type { RuntimeFilter, ScheduleItem } from "../model/types";
import {
  epochMs,
  graceMs,
  isAirable,
  offsetMs,
  startMs,
} from "../model/schedule";
import type { SchedulerSettings, TitleKeeps } from "../model/schedule";
import { cutoff } from "./epochs";
import { apply as applyTrimWindow } from "./trimWindow";

/** Every settings field [inputsOf] reads: two channels whose inputs are equal have the same pool on every day. */
export interface EpochPoolInputs {
  readonly minRuntimeMs: bigint;
  readonly epochMs: bigint;
  readonly startMs: bigint;
  readonly offsetMs: bigint;
  readonly graceMs: bigint;
  readonly runtimeFilter: RuntimeFilter | null;
}

/** The runtime window, and the epoch and grace the cutoff `S - G` comes from. */
export function inputsOf(settings: SchedulerSettings): EpochPoolInputs {
  return {
    minRuntimeMs: settings.minRuntimeMs,
    epochMs: epochMs(settings),
    startMs: startMs(settings),
    offsetMs: offsetMs(settings),
    graceMs: graceMs(settings),
    runtimeFilter: settings.runtimeFilter,
  };
}

/**
 * The pool of epoch [n] from [items], in canonical ID order (ascending, as 32 ASCII bytes), with no trim window.
 * An item is in it when it was created before `S - G`, is not deleted before `S - G`, and is airable. Throws
 * [ModelError] naming the ID when two inputs share one, whether or not either would be kept.
 */
export function build(
  settings: SchedulerSettings,
  items: readonly ScheduleItem[],
  n: bigint,
): readonly ScheduleItem[] {
  // Input already in canonical order (every day pool and every snapshot is) is unique by construction.
  const canonical = isStrictlyAscending(items);
  if (!canonical) requireUniqueIds(items);
  const cutoffMs = cutoff(settings, n);
  const kept = items.filter((item) => isInPool(item, cutoffMs, settings));
  return canonical ? kept : [...kept].sort(compareById);
}

/**
 * The pool of the day: [pool] (the result of [build]) with the trim window of [keeps] applied; [pool] itself when
 * [keeps] is empty. It is cheap (no layout), so a caller that keeps the day's pool can work it out when the day is
 * made. Claims and coverage checks use [build], never this.
 */
export function dayPool(
  pool: readonly ScheduleItem[],
  n: bigint,
  keeps: TitleKeeps,
): readonly ScheduleItem[] {
  return applyTrimWindow(pool, n, keeps);
}

/** [build] and then [dayPool]: for the tests of the window. */
export function buildDay(
  settings: SchedulerSettings,
  items: readonly ScheduleItem[],
  n: bigint,
  keeps: TitleKeeps,
): readonly ScheduleItem[] {
  return dayPool(build(settings, items, n), n, keeps);
}

/** Canonical IDs are lower-case ASCII hex, so comparing them as strings compares their bytes. */
function compareById(a: ScheduleItem, b: ScheduleItem): number {
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function isStrictlyAscending(items: readonly ScheduleItem[]): boolean {
  for (let index = 1; index < items.length; index++) {
    if (items[index - 1].id >= items[index].id) return false;
  }
  return true;
}

function isInPool(
  item: ScheduleItem,
  cutoffMs: bigint,
  settings: SchedulerSettings,
): boolean {
  const deleted = item.deletedAtMs;
  return (
    item.createdAtMs < cutoffMs &&
    (deleted === null || deleted >= cutoffMs) &&
    isAirable(settings, item.runtimeMs, item.kind)
  );
}

function requireUniqueIds(items: readonly ScheduleItem[]): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) {
      throw new ModelError(
        `Duplicate item ID ${item.id}: an item may be given only once`,
      );
    }
    seen.add(item.id);
  }
}
