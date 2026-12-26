// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId, ScheduleItem } from "../model/types";

/** At most this many candidates are looked at; the rest of the pool is ignored. */
export const MAX_FIT_CANDIDATES = 64;

const MS_PER_SECOND = 1_000;
const UNSET = -1;
const START = -2;

/**
 * The positions in [candidates] (ascending) of the items whose weights add up to the most seconds that fit in
 * [budgetMs] (a whole-second subset-sum). Weights round up and the budget rounds down, so the real sum never exceeds
 * the budget. Ties go to the set reached first when candidates are taken in order. Only the first
 * [MAX_FIT_CANDIDATES] candidates that fit alone count. A weight is at least one second ([IllegalArgumentException]
 * otherwise), and a budget over one day counts as one day.
 */
export function bestFit(
  candidates: readonly ScheduleItem[],
  budgetMs: number,
  weightMs: (item: ScheduleItem) => number,
): number[] {
  const budget = budgetSeconds(budgetMs);
  if (budget <= 0) return [];
  const positions = Array.from(candidates.keys())
    .filter((it) => seconds(weightMs(candidates[it])) <= budget)
    .slice(0, MAX_FIT_CANDIDATES);
  const pool = positions.map((it) => candidates[it]);
  // reach[s]: the index in pool of the item that first made s reachable; the sum before it is s - w(item).
  const reach = new Int32Array(budget + 1).fill(UNSET);
  reach[0] = START;
  // `reach` is written once and a sum is read back only through earlier writes, so no later item changes the answer for the
  // full budget: stop there. And no sum above the weights seen so far can be reached.
  let total = 0;
  for (let index = 0; index < pool.length && reach[budget] === UNSET; index++) {
    const w = seconds(weightMs(pool[index]));
    total += w;
    for (let s = Math.min(budget, total); s >= w; s--) {
      if (reach[s] === UNSET && reach[s - w] !== UNSET) reach[s] = index;
    }
  }
  const chosen = new Array<boolean>(pool.length).fill(false);
  let s = lastSet(reach);
  while (s > 0) {
    const index = reach[s];
    chosen[index] = true;
    s -= seconds(weightMs(pool[index]));
  }
  return positions.filter((_position, i) => chosen[i]);
}

/**
 * Like [bestFit] for the ordered modes, where within a group only a prefix (in candidate order) may be taken. A group's
 * first candidate that does not fit alone passes the group over: it and the group's later candidates are dropped, as
 * in the end-of-day fill. At most one prefix is taken per group. Returns positions in [candidates], ascending.
 */
export function bestGroupedFit(
  candidates: readonly ScheduleItem[],
  groupOf: (item: ScheduleItem) => CanonicalId,
  budgetMs: number,
  weightMs: (item: ScheduleItem) => number,
): number[] {
  const budget = budgetSeconds(budgetMs);
  if (budget <= 0) return [];
  const positions = groupedPool(candidates, groupOf, budget, weightMs);
  const pool = positions.map((it) => candidates[it]);
  // Pool indexes per group, in order of the group's first kept candidate.
  const groups = new Map<CanonicalId, number[]>();
  pool.forEach((item, i) => {
    const group = groupOf(item);
    const members = groups.get(group);
    if (members === undefined) {
      groups.set(group, [i]);
    } else {
      members.push(i);
    }
  });
  // prefixSum[i]: the weight of the group's prefix that ends with pool item i.
  const prefixSum = new Int32Array(pool.length);
  for (const members of groups.values()) {
    let running = 0;
    for (const index of members) {
      running += seconds(weightMs(pool[index]));
      prefixSum[index] = running;
    }
  }
  // reach[s]: the pool index of the last item of the prefix that first made s reachable.
  const reach = new Int32Array(budget + 1).fill(UNSET);
  reach[0] = START;
  const snapshot = new Int32Array(budget + 1);
  let total = 0;
  for (const members of groups.values()) {
    if (reach[budget] !== UNSET) break;
    snapshot.set(reach);
    total += prefixSum[members[members.length - 1]];
    for (let s = Math.min(budget, total); s >= 1; s--) {
      for (const index of members) {
        const w = prefixSum[index];
        if (reach[s] === UNSET && s >= w && snapshot[s - w] !== UNSET) {
          reach[s] = index;
        }
      }
    }
  }
  const chosen = new Array<boolean>(pool.length).fill(false);
  let s = lastSet(reach);
  while (s > 0) {
    const last = reach[s];
    // The prefix is the group's items up to and including `last`.
    for (const index of groups.get(groupOf(pool[last]))!) {
      if (index > last) break;
      chosen[index] = true;
    }
    s -= prefixSum[last];
  }
  return positions.filter((_position, i) => chosen[i]);
}

/**
 * The cut and the cap, as positions in [candidates]: a passed-over group loses its tail, then the first
 * [MAX_FIT_CANDIDATES] remain.
 */
function groupedPool(
  candidates: readonly ScheduleItem[],
  groupOf: (item: ScheduleItem) => CanonicalId,
  budget: number,
  weightMs: (item: ScheduleItem) => number,
): number[] {
  const passedOver = new Set<CanonicalId>();
  const pool: number[] = [];
  for (let position = 0; position < candidates.length; position++) {
    const candidate = candidates[position];
    const group = groupOf(candidate);
    const fits = seconds(weightMs(candidate)) <= budget;
    if (!fits) passedOver.add(group);
    if (fits && !passedOver.has(group)) pool.push(position);
  }
  return pool.slice(0, MAX_FIT_CANDIDATES);
}

/**
 * The largest budget looked at, in seconds: one day, the longest epoch. A longer budget is cut to it, so a weight (at
 * most this plus one once clamped) and the sum of [MAX_FIT_CANDIDATES] of them stay far inside an Int.
 */
const MAX_BUDGET_SECONDS = 86_400;

function budgetSeconds(budgetMs: number): number {
  return Math.min(Math.floor(budgetMs / MS_PER_SECOND), MAX_BUDGET_SECONDS);
}

/** [ms] in whole seconds, rounded up, without overflow; past the largest budget it is clamped to one more. */
function seconds(ms: number): number {
  if (ms < MS_PER_SECOND) {
    throw new RangeError(`A weight is at least one second, got ${ms} ms`);
  }
  const up = Math.floor(ms / MS_PER_SECOND) + (ms % MS_PER_SECOND > 0 ? 1 : 0);
  return Math.min(up, MAX_BUDGET_SECONDS + 1);
}

function lastSet(reach: Int32Array): number {
  let s = reach.length - 1;
  while (reach[s] === UNSET) s--;
  return s;
}
