// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `TrimWindow.kt`: the trim window (docs/rules-format.md, "The pool of an epoch"), the last step of the
 * pool of a day, in every mode. Integer arithmetic only.
 */

import type { CanonicalId, ScheduleItem } from "../model/types";
import { titleCapOf, titleKeepsIsEmpty } from "../model/schedule";
import type { TitleKeeps } from "../model/schedule";
import { floorMod } from "../primitives/epochs";
import { inGroupKey } from "./orderings";

/** One capped series: its cap, and the episodes of the pool in the order the window counts them. */
interface CappedSeries {
  readonly cap: bigint;
  readonly members: ScheduleItem[];
}

/**
 * [pool] with the window of day [n] applied, in canonical ID order. The same [pool] when [keeps] is empty. For a
 * capped series the pool keeps the `k` episodes `e[floorMod(start + j, s)]`, with `start = floorMod(floorMod(n, s) * k, s)`.
 */
export function apply(
  pool: readonly ScheduleItem[],
  n: bigint,
  keeps: TitleKeeps,
): readonly ScheduleItem[] {
  const ordered =
    titleKeepsIsEmpty(keeps) || isAscending(pool)
      ? pool
      : [...pool].sort(compareById);
  const dropped = titleKeepsIsEmpty(keeps)
    ? new Set<CanonicalId>()
    : droppedBy(ordered, n, keeps);
  if (dropped.size === 0) return ordered;
  const trimmed: ScheduleItem[] = [];
  for (const item of ordered) if (!dropped.has(item.id)) trimmed.push(item);
  return trimmed;
}

// The IDs the window of day [n] takes out of [pool], over every series that has a cap.
function droppedBy(
  pool: readonly ScheduleItem[],
  n: bigint,
  keeps: TitleKeeps,
): Set<CanonicalId> {
  const capped = new Map<CanonicalId, CappedSeries>();
  for (const item of pool) {
    const series = item.seriesId;
    if (item.kind !== "Episode" || series === null) continue;
    const cap = titleCapOf(keeps, series);
    if (cap === null) continue;
    const held = capped.get(series);
    if (held === undefined) {
      capped.set(series, { cap, members: [item] });
    } else {
      held.members.push(item);
    }
  }
  const dropped = new Set<CanonicalId>();
  for (const series of capped.values()) {
    addDropped(dropped, series.members, series.cap, n);
  }
  return dropped;
}

function addDropped(
  dropped: Set<CanonicalId>,
  members: ScheduleItem[],
  cap: bigint,
  n: bigint,
): void {
  members.sort(inGroupKey);
  const size = BigInt(members.length);
  const count = prefixCount(members, cap);
  if (BigInt(count) >= size) return;
  const start = floorMod(floorMod(n, size) * BigInt(count), size);
  const kept = new Array<boolean>(members.length).fill(false);
  for (let j = 0; j < count; j++) {
    kept[Number((start + BigInt(j)) % size)] = true;
  }
  for (let index = 0; index < members.length; index++) {
    if (!kept[index]) dropped.add(members[index].id);
  }
}

/** Canonical IDs are lower-case ASCII hex, so comparing them as strings compares their bytes. */
function compareById(a: ScheduleItem, b: ScheduleItem): number {
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function isAscending(items: readonly ScheduleItem[]): boolean {
  for (let index = 1; index < items.length; index++) {
    if (items[index - 1].id >= items[index].id) return false;
  }
  return true;
}

// The largest j in 1..size whose first j runtimes sum to at most the cap; 1 when even the first is over.
function prefixCount(members: readonly ScheduleItem[], cap: bigint): number {
  let sum = 0n;
  let count = 0;
  for (const member of members) {
    sum += member.runtimeMs;
    if (sum > cap) break;
    count++;
  }
  return Math.max(count, 1);
}
