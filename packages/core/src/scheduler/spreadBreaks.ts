// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `SpreadBreaks.kt`: off the grid, one candidate fill laid out as breaks at run boundaries (S1 to S4).
 *
 * Times are milliseconds in `bigint`; the whole-second fit of `breaks.ts` takes a `number` budget and weights.
 */

import { BREAK, programContent } from "../model/schedule";
import type { ScheduleBlock } from "../model/schedule";
import type { CanonicalId, ScheduleItem } from "../model/types";
import { bestFit, bestGroupedFit } from "./breaks";
import type { SpreadEnd } from "./spread";
import { BREAK_SPACING_MS, MIN_CARD_MS } from "./spread";

const MS_PER_SECOND = 1_000n;

/**
 * One candidate fill laid out as breaks: the break [points] in order (the last is `c`), the units placed in each break
 * in the order they were placed, each break's card length, the ordered modes' [fill] after the last break's card, and
 * the runtime [placed].
 */
export class BreakPlan {
  constructor(
    public readonly points: readonly bigint[],
    public readonly units: readonly (readonly (readonly ScheduleItem[])[])[],
    public readonly cards: readonly bigint[],
    public readonly fill: readonly ScheduleItem[],
    public readonly placed: bigint,
  ) {}
}

/**
 * Off the grid: each candidate fill is laid out as breaks ([plan]) and the one that places the most runtime is kept,
 * ties to the earliest candidate. The ordered modes try the grouped best fit, then first fit; `shuffle` and `curated`
 * the best fit of the items that have not aired, the best fit of all, then first fit.
 */
export function spread(
  end: SpreadEnd,
  regular: readonly ScheduleBlock[],
): readonly ScheduleBlock[] {
  const leftover = Number(end.end - end.c);
  const runtime = (item: ScheduleItem) => Number(item.runtimeMs);
  const candidates = end.wraps
    ? [
        end.bestFitOf(end.unaired(), leftover, runtime),
        bestFit(end.visit, leftover, runtime),
        end.firstFit(),
      ]
    : [
        bestGroupedFit(
          end.visit,
          (item) => end.groupKey(item),
          leftover,
          runtime,
        ),
        end.firstFit(),
      ];
  const earliest = end.earliestPoints();
  let best: BreakPlan | undefined;
  for (const fill of candidates) {
    const laid = plan(end, fill, earliest);
    if (best === undefined || laid.placed > best.placed) best = laid;
  }
  return emit(end, regular, best!);
}

// S1 to S4 for the candidate [fill] (visit indices).
function plan(
  end: SpreadEnd,
  fill: readonly number[],
  earliest: ReadonlyMap<CanonicalId, bigint>,
): BreakPlan {
  const leftover = end.end - end.c;
  const sum = fill.reduce((total, v) => total + end.visit[v].runtimeMs, 0n);
  const r0 = leftover - sum;
  const n0 = end.wraps ? BigInt(fill.length) : 0n;
  const k = Number(
    maxOf(
      1n,
      minOf((end.end - end.start) / BREAK_SPACING_MS, n0 + r0 / MIN_CARD_MS),
    ),
  );
  const breakPoints = points(end, k);
  const units: ScheduleItem[][][] = breakPoints.map(() => []);
  const placed = end.wraps
    ? placeUnits(end, fill, breakPoints, units, earliest)
    : sum;
  const ordered = end.wraps ? [] : end.itemsAt(fill);
  return new BreakPlan(
    breakPoints,
    units,
    cards(leftover - placed, breakPoints.length),
    ordered,
    placed,
  );
}

/**
 * S2: the break points. `c` is always one; then for each target `t_i`, the run end inside the regular layout nearest
 * to it (ties to the earlier) that has an unchosen run end between it and every chosen point; a target with none is
 * skipped.
 */
function points(end: SpreadEnd, k: number): bigint[] {
  if (end.runEnds.length === 0) return [end.c];
  const chosen: number[] = [end.runEnds.length - 1];
  for (let i = 0; i < k - 1; i++) {
    const target =
      end.start + (BigInt(i + 1) * (end.c - end.start)) / BigInt(k);
    let pick = -1;
    // Every run end but the last lies strictly inside (start, c).
    for (let j = 0; j < end.runEnds.length - 1; j++) {
      const closer =
        pick < 0 ||
        abs(end.runEnds[j] - target) < abs(end.runEnds[pick] - target);
      if (closer && !chosen.includes(j) && separated(j, chosen)) pick = j;
    }
    if (pick >= 0) chosen.push(pick);
  }
  return [...chosen].sort((a, b) => a - b).map((it) => end.runEnds[it]);
}

// True when an unchosen run end lies strictly between run end [j] and every chosen one. Equivalent to the Kotlin's
// check against every chosen index, in O(k) and with no allocation: when the nearest chosen index on a side is at least
// two away, the index next to [j] on that side is unchosen and lies between [j] and every chosen index on that side;
// when it is adjacent, nothing lies between [j] and it. (A run count in the tens of thousands is possible from library
// data, so the per-candidate cost matters.)
function separated(j: number, chosen: readonly number[]): boolean {
  let below = -1;
  let above = -1;
  for (const q of chosen) {
    if (q < j && (below < 0 || q > below)) below = q;
    if (q > j && (above < 0 || q < above)) above = q;
  }
  return (below < 0 || j - below >= 2) && (above < 0 || above - j >= 2);
}

/**
 * S3 for `shuffle` and `curated`: the fill as units (each item in `shuffle`, each group in `curated`, ordered by their
 * first place in the fill, the items of a unit in cycle order), unit `j` placed at the first break from `j mod k'` on
 * whose point its group may take, or dropped. Returns the runtime placed.
 */
function placeUnits(
  end: SpreadEnd,
  fill: readonly number[],
  points: readonly bigint[],
  units: ScheduleItem[][][],
  earliest: ReadonlyMap<CanonicalId, bigint>,
): bigint {
  const byGroup = new Map<CanonicalId | number, number[]>();
  for (let index = 0; index < fill.length; index++) {
    const v = fill[index];
    const key: CanonicalId | number =
      end.settings.orderingMode === "curated"
        ? end.groupKey(end.visit[v])
        : index;
    const members = byGroup.get(key);
    if (members === undefined) byGroup.set(key, [v]);
    else members.push(v);
  }
  let placed = 0n;
  let j = 0;
  for (const members of byGroup.values()) {
    const unit = [...members]
      .sort((a, b) => end.cycleIndex(a) - end.cycleIndex(b))
      .map((v) => end.visit[v]);
    const from = earliest.get(end.groupKey(unit[0]));
    let at = -1;
    for (let it = j % points.length; it < points.length; it++) {
      if (from === undefined || points[it] >= from) {
        at = it;
        break;
      }
    }
    if (at >= 0) {
      units[at].push(unit);
      placed += unit.reduce((total, item) => total + item.runtimeMs, 0n);
    }
    j++;
  }
  return placed;
}

/**
 * S4: [remainder] as cards: `m` of them, on breaks `(j + 1) * k' / m - 1`, each `R / m` cut to whole seconds, and the
 * last also taking what that cut leaves.
 */
function cards(remainder: bigint, breaks: number): bigint[] {
  const out: bigint[] = new Array<bigint>(breaks).fill(0n);
  if (remainder === 0n) return out;
  const m = Number(maxOf(1n, minOf(BigInt(breaks), remainder / MIN_CARD_MS)));
  const each = (remainder / BigInt(m) / MS_PER_SECOND) * MS_PER_SECOND;
  for (let j = 0; j < m; j++) {
    out[Math.floor(((j + 1) * breaks) / m) - 1] += each;
  }
  out[breaks - 1] += remainder - BigInt(m) * each;
  return out;
}

// The regular blocks with [plan]'s breaks after the runs that end at its points, every later block moved by them.
function emit(
  end: SpreadEnd,
  regular: readonly ScheduleBlock[],
  plan: BreakPlan,
): readonly ScheduleBlock[] {
  const out: ScheduleBlock[] = [];
  let shift = 0n;
  let next = 0;
  if (plan.points[0] === end.start) {
    shift += emitBreak(end, out, plan, next++, end.start);
  }
  for (const block of regular) {
    out.push({
      startMs: block.startMs + shift,
      endMs: block.endMs + shift,
      content: block.content,
    });
    if (next < plan.points.length && plan.points[next] === block.endMs) {
      shift += emitBreak(end, out, plan, next++, block.endMs + shift);
    }
  }
  return out;
}

// Break [index] at [at]: its units, then its card; the last break of an ordered mode is its card, then the fill, or
// the fill, then its card when the card is under MIN_CARD_MS. Returns its length.
function emitBreak(
  end: SpreadEnd,
  out: ScheduleBlock[],
  plan: BreakPlan,
  index: number,
  at: bigint,
): bigint {
  let cursor = at;
  const programmes = plan.units[index].flat();
  // A plain loop, not push(...fill): the fill can hold tens of thousands of items, past Hermes' argument limit.
  if (index === plan.points.length - 1)
    for (const item of plan.fill) programmes.push(item);
  const card = plan.cards[index];
  const cardFirst = !end.wraps && card >= MIN_CARD_MS;
  if (cardFirst && card > 0n) {
    out.push({ startMs: cursor, endMs: cursor + card, content: BREAK });
    cursor += card;
  }
  for (const item of programmes) {
    out.push({
      startMs: cursor,
      endMs: cursor + item.runtimeMs,
      content: programContent(item.id),
    });
    cursor += item.runtimeMs;
  }
  if (!cardFirst && card > 0n) {
    out.push({ startMs: cursor, endMs: cursor + card, content: BREAK });
    cursor += card;
  }
  return cursor - at;
}

/** Kotlin's `maxOf` on two longs. */
function maxOf(a: bigint, b: bigint): bigint {
  return a > b ? a : b;
}

/** Kotlin's `minOf` on two longs. */
function minOf(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

/** `kotlin.math.abs` on a long. */
function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}
