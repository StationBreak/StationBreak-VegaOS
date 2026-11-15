// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `Spread.kt`: the end of the day spread as station breaks (rules format version 5).
 *
 * Times are milliseconds in `bigint`; the whole-second fits of `breaks.ts` take a `number` budget.
 */

import type { CanonicalId, ScheduleItem } from "../model/types";
import { scheduleItemGroupId } from "../model/types";
import { BREAK, gridMs, programContent, SLATE } from "../model/schedule";
import type { ScheduleBlock, SchedulerSettings } from "../model/schedule";
import { floorDiv } from "../primitives/epochs";
import type { OrderingMode } from "../rules/vocabulary";
import { bestFit, bestGroupedFit } from "./breaks";
import type { GroupRules } from "./groupRules";
import { groupId } from "./groupRules";
import type { PastAiring } from "./pastAiring";
import { spread as spreadBreaks } from "./spreadBreaks";
import { startAtOrAfter } from "./timeline";

/** The target spacing of the breaks: one per 150 minutes of the laid-out window. */
export const BREAK_SPACING_MS = 9_000_000n;

/** The shortest card share, 60 s, unless the whole remainder is shorter. */
export const MIN_CARD_MS = 60_000n;

/**
 * The spread end of the day (rules format version 5): the time the regular layout leaves before [layoutEnd] is filled
 * with a best fit of the items the planned end may visit and spread as station breaks at run boundaries. Returns every
 * block of `[layoutStart, layoutEnd)`: the [regular] blocks (moved later by the breaks before them) with the breaks.
 *
 * - [runEnds]: the end of each run of the regular layout, in order; the last is `c`, the end of the regular layout.
 * - [visit]: the items the planned end visits, from the first item of the run that did not fit; [firstItem] is that
 *   item's index in the cycle's items, so a visit item's cycle index is `(firstItem + v) mod visit.size` in the modes
 *   that wrap.
 * - [aired]: what aired before [layoutStart] (`layoutTail`'s `pastAirings`) and every programme of [regular], each with
 *   its end before any shift. An airing that ends after [layoutStart] is one of the regular layout's.
 */
export function spread(
  settings: SchedulerSettings,
  regular: readonly ScheduleBlock[],
  runEnds: readonly bigint[],
  visit: readonly ScheduleItem[],
  firstItem: number,
  aired: readonly PastAiring[],
  groups: GroupRules,
  layoutStart: bigint,
  layoutEnd: bigint,
): readonly ScheduleBlock[] {
  const end = new SpreadEnd(
    settings,
    runEnds,
    visit,
    firstItem,
    aired,
    groups,
    layoutStart,
    layoutEnd,
  );
  // The Kotlin `SpreadEnd.spread`: the off-the-grid layout, in `spreadBreaks.ts`.
  return settings.alignToGrid
    ? onGrid(end, regular)
    : spreadBreaks(end, regular);
}

/** The inputs of [spread] that every step reads, and the steps both layouts share. */
export class SpreadEnd {
  private readonly mode: OrderingMode;

  /** `shuffle` and `curated` wrap the visit and spread their fill; the other modes are ordered. */
  readonly wraps: boolean;

  /** The end of the regular layout. */
  readonly c: bigint;

  constructor(
    public readonly settings: SchedulerSettings,
    public readonly runEnds: readonly bigint[],
    public readonly visit: readonly ScheduleItem[],
    public readonly firstItem: number,
    public readonly aired: readonly PastAiring[],
    public readonly groups: GroupRules,
    public readonly start: bigint,
    public readonly end: bigint,
  ) {
    this.mode = settings.orderingMode;
    this.wraps = this.mode === "shuffle" || this.mode === "curated";
    this.c = runEnds.length === 0 ? start : runEnds[runEnds.length - 1];
  }

  /** The group an item is judged by: the walk's group, the series or the item, or for `shuffle` the item. */
  groupKey(item: ScheduleItem): CanonicalId {
    if (this.mode === "shuffle") return item.id;
    if (this.mode === "curated" || this.mode === "rotation") {
      return groupId(this.groups, item);
    }
    // The ordered modes: chronological, randomInOrder and inOrder.
    return scheduleItemGroupId(item);
  }

  /**
   * Today's planned end as a selection, in visit indices: from `c`, each item at the next grid mark when aligned,
   * taken when it ends by [end]; in the ordered modes a group is passed over at its first item that does not fit.
   */
  firstFit(): number[] {
    const passedOver = new Set<CanonicalId>();
    const chosen: number[] = [];
    let cursor = this.c;
    for (const v of this.visit.keys()) {
      const item = this.visit[v];
      const group = this.groupKey(item);
      if (!this.wraps && passedOver.has(group)) continue;
      const at = startAtOrAfter(this.settings, cursor);
      if (at + item.runtimeMs <= this.end) {
        chosen.push(v);
        cursor = at + item.runtimeMs;
      } else if (!this.wraps) {
        passedOver.add(group);
      }
    }
    return chosen;
  }

  /** The visit indices of the items that have not aired (by canonical ID), in visit order. */
  unaired(): number[] {
    const airedIds = new Set<CanonicalId>();
    for (const airing of this.aired) airedIds.add(airing.item.id);
    return Array.from(this.visit.keys()).filter(
      (v) => !airedIds.has(this.visit[v].id),
    );
  }

  /** [bestFit] over the visit items at [subset] (visit indices, ascending), as visit indices. */
  bestFitOf(
    subset: readonly number[],
    budgetMs: number,
    weightMs: (item: ScheduleItem) => number,
  ): number[] {
    return bestFit(this.itemsAt(subset), budgetMs, weightMs).map(
      (it) => subset[it],
    );
  }

  /** The visit items at [indices]. */
  itemsAt(indices: readonly number[]): ScheduleItem[] {
    return indices.map((it) => this.visit[it]);
  }

  /** The cycle index of visit item [v]: the walk's order. */
  cycleIndex(v: number): number {
    return (this.firstItem + v) % this.visit.length;
  }

  /**
   * The earliest break point each group may take, from what aired: in `curated` its last airing's end plus
   * `repeatGapMs`; in `shuffle` just after the end of the run of its last airing (for an airing before [start],
   * its own end). Groups with no airing are absent.
   */
  earliestPoints(): Map<CanonicalId, bigint> {
    const out = new Map<CanonicalId, bigint>();
    const gap = this.settings.curated?.repeatGapMs ?? 0n;
    for (const airing of this.aired) {
      const earliest =
        this.mode === "curated" ? airing.endMs + gap : this.runEnd(airing) + 1n;
      const key = this.groupKey(airing.item);
      const previous = out.get(key);
      if (previous === undefined || earliest > previous) out.set(key, earliest);
    }
    return out;
  }

  // The end of the run [a] aired in: an entry of runEnds for the regular layout's airings, its own end otherwise.
  private runEnd(airing: PastAiring): bigint {
    // No run end (no run fitted): its own end, never a read past the list.
    if (airing.endMs <= this.start || this.runEnds.length === 0)
      return airing.endMs;
    let low = 0;
    let high = this.runEnds.length - 1;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.runEnds[mid] >= airing.endMs) high = mid;
      else low = mid + 1;
    }
    return this.runEnds[low];
  }
}

/**
 * Grid first: today's planned end with the best fit by slot length added (in `shuffle` and `curated` the best fit of
 * the unaired items unless all items fill more), and no spreading. The kept selection is laid
 * out as the planned end lays it (each item at the next grid mark, gaps as slates), then one break to [SpreadEnd.end].
 */
export function onGrid(
  end: SpreadEnd,
  regular: readonly ScheduleBlock[],
): readonly ScheduleBlock[] {
  const budget = Number(end.end - startAtOrAfter(end.settings, end.c));
  const slot = (item: ScheduleItem) => Number(slotOf(end, item));
  const slotSum = (selection: readonly number[]) =>
    selection.reduce((total, v) => total + slot(end.visit[v]), 0);
  let chosen: number[];
  if (end.wraps) {
    // As off the grid, the items that have not aired come first: their best fit is kept unless the best fit of all
    // fills more slot time (ties to the unaired).
    const fresh = end.bestFitOf(end.unaired(), budget, slot);
    const any = bestFit(end.visit, budget, slot);
    chosen = slotSum(any) > slotSum(fresh) ? any : fresh;
  } else {
    chosen = bestGroupedFit(
      end.visit,
      (item) => end.groupKey(item),
      budget,
      slot,
    );
  }
  const withExtra = [...chosen];
  const extra = extraItem(end, chosen);
  if (extra !== null) withExtra.push(extra);
  const first = end.firstFit();
  const kept =
    endOnGrid(end, first) > endOnGrid(end, withExtra) ? first : withExtra;
  const out: ScheduleBlock[] = [...regular];
  let cursor = end.c;
  for (const v of kept) {
    const item = end.visit[v];
    const at = startAtOrAfter(end.settings, cursor);
    if (at > cursor) out.push({ startMs: cursor, endMs: at, content: SLATE });
    out.push({
      startMs: at,
      endMs: at + item.runtimeMs,
      content: programContent(item.id),
    });
    cursor = at + item.runtimeMs;
  }
  if (cursor < end.end) {
    out.push({ startMs: cursor, endMs: end.end, content: BREAK });
  }
  return out;
}

// An item's runtime rounded up to the grid.
function slotOf(end: SpreadEnd, item: ScheduleItem): bigint {
  const grid = gridMs(end.settings);
  return floorDiv(item.runtimeMs + grid - 1n, grid) * grid;
}

// Where [selection] ends when laid out from c, each item at the next grid mark.
function endOnGrid(end: SpreadEnd, selection: readonly number[]): bigint {
  let cursor = end.c;
  for (const v of selection) {
    cursor = startAtOrAfter(end.settings, cursor) + end.visit[v].runtimeMs;
  }
  return cursor;
}

/**
 * The extra pass: after [chosen], the first eligible visit item that still ends by the end from the next grid mark, or
 * null. In the ordered modes only the item right after its group's chosen prefix (or a group's first item when none of
 * it is chosen) is eligible; in `shuffle` and `curated` any item not chosen.
 */
function extraItem(end: SpreadEnd, chosen: readonly number[]): number | null {
  const from = startAtOrAfter(end.settings, endOnGrid(end, chosen));
  const chosenIds = new Set<CanonicalId>();
  for (const v of chosen) chosenIds.add(end.visit[v].id);
  const prefix = new Map<CanonicalId, number>();
  for (const v of chosen) {
    const group = end.groupKey(end.visit[v]);
    prefix.set(group, (prefix.get(group) ?? 0) + 1);
  }
  const seen = new Map<CanonicalId, number>();
  for (let v = 0; v < end.visit.length; v++) {
    const item = end.visit[v];
    let eligible: boolean;
    if (end.wraps) {
      eligible = !chosenIds.has(item.id);
    } else {
      const group = end.groupKey(item);
      const position = seen.get(group) ?? 0;
      seen.set(group, position + 1);
      eligible = position === (prefix.get(group) ?? 0);
    }
    if (eligible && from + item.runtimeMs <= end.end) return v;
  }
  return null;
}
