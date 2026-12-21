// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `CuratedWalk.kt`: the `curated` walk, in which groups take turns by least airtime, no group again
 * within the repeat gap while another can go, and short episodes in pairs.
 */

import type { CanonicalId, ScheduleItem } from "../model/types";
import { titleWeightOf } from "../model/schedule";
import type { SchedulerSettings } from "../model/schedule";
import type { GroupKind, GroupRules } from "./groupRules";
import { groupId, groupKind } from "./groupRules";
import { inGroupKey, releaseKey, shuffleKey } from "./orderings";
import { run } from "./runs";
import type { Run } from "./runs";
import { slotMs } from "./timeline";

/** The jitter of a group's first pass: its key modulo 90 minutes of airtime, in milliseconds. */
const JITTER_MS = 5_400_000n;

/** A pass counts airtime in sixths of a millisecond, so a weight of 2 or 3 divides it without a remainder loss. */
const PASS_SCALE = 6n;

/** Nothing has aired yet: the `last(g)` of a group that has not had a turn. */
const NEVER = -(1n << 63n);

/**
 * One group of the curated walk: its [id], its [key] (`splitmix64(seed_n + fnv1a64(id))`), its [queue] already in
 * the order it airs (rotated to start at `key mod size`; unused when [fixed] is set, where it only lists the members),
 * its [weight] (1 to 3) and whether its episodes [pairs].
 */
export class WalkGroup {
  constructor(
    public readonly id: CanonicalId,
    public readonly key: bigint,
    public readonly queue: readonly ScheduleItem[],
    public readonly weight: number,
    public readonly pairs: boolean,
    /** Version 6: the group's runs, already formed, rotated and repeated by weight; null in a per-day walk. */
    public readonly fixed: readonly Run[] | null = null,
  ) {}

  /** The turns the group has: its runs when they are fixed, else its items. */
  get units(): number {
    return this.fixed?.length ?? this.queue.length;
  }
}

/**
 * One step of the walk as a test sees it: the [clock] before the step, the groups [ready] then (empty when the step
 * is [relaxed], taking the longest gap), the [chosen] group, its [run], the [slotMs] the run takes on the clock and
 * the group's pass before and after.
 */
export class WalkStep {
  constructor(
    public readonly clock: bigint,
    public readonly ready: readonly CanonicalId[],
    public readonly relaxed: boolean,
    public readonly chosen: CanonicalId,
    public readonly run: readonly CanonicalId[],
    public readonly slotMs: bigint,
    public readonly passBefore: bigint,
    public readonly passAfter: bigint,
  ) {}
}

/** The natural order of two canonical IDs: code unit by code unit, which is Kotlin's `String.compareTo`. */
function compareIds(a: CanonicalId, b: CanonicalId): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * The runs of the `curated` order for [pool] on the day with the seed [seedN]: every group of the pool takes turns,
 * the group with the least airtime first, no group again within `curated.repeatGapMs` while another can go, episodes
 * of at most `curated.pairUpToMs` in pairs. Whole numbers only.
 */
export function curatedRuns(
  pool: readonly ScheduleItem[],
  seedN: bigint,
  groups: GroupRules,
  settings: SchedulerSettings,
  onStep: ((step: WalkStep) => void) | null = null,
): readonly Run[] {
  const members = membersOf(pool, groups);
  const walkGroupsBuilt: WalkGroup[] = [];
  for (const [id, items] of members) {
    walkGroupsBuilt.push(walkGroupOf(id, items, seedN, groups));
  }
  return walkGroups(walkGroupsBuilt, settings, onStep);
}

function walkGroupOf(
  id: CanonicalId,
  items: ScheduleItem[],
  seedN: bigint,
  groups: GroupRules,
): WalkGroup {
  const kind = groupKind(groups, items[0]);
  sortGroup(items, kind);
  const key = shuffleKey(seedN, id);
  const size = items.length;
  const start = Number(key % BigInt(size));
  const queue: ScheduleItem[] = [];
  for (let offset = 0; offset < size; offset++) {
    queue.push(items[(start + offset) % size]);
  }
  return new WalkGroup(
    id,
    key,
    queue,
    groupWeight(items, groups),
    kind === "Series",
  );
}

/** The pool's groups: group ID to members. */
export function membersOf(
  pool: readonly ScheduleItem[],
  groups: GroupRules,
): Map<CanonicalId, ScheduleItem[]> {
  const members = new Map<CanonicalId, ScheduleItem[]>();
  for (const item of pool) {
    const id = groupId(groups, item);
    const held = members.get(id);
    if (held === undefined) {
      members.set(id, [item]);
    } else {
      held.push(item);
    }
  }
  return members;
}

/** Puts a group's members in the order of its queue before the rotation: step 2 of the walk. */
export function sortGroup(items: ScheduleItem[], kind: GroupKind): void {
  switch (kind) {
    case "Series":
      items.sort(inGroupKey);
      break;
    case "Collection":
      items.sort(releaseKey);
      break;
    case "Single":
      break;
  }
}

/** The weight of a group: the largest weight of a member's title (step 3 of the walk). */
export function groupWeight(
  items: readonly ScheduleItem[],
  groups: GroupRules,
): number {
  let weight = 1;
  for (const item of items) {
    const w = titleWeightOf(groups.weights, item.seriesId ?? item.id);
    if (w > weight) weight = w;
  }
  return weight;
}

/** The pairing rule: two episodes of a series pair when both are at most [pairUpToMs] long. */
function pairUp(
  first: ScheduleItem,
  second: ScheduleItem,
  pairUpToMs: bigint,
): boolean {
  return first.runtimeMs <= pairUpToMs && second.runtimeMs <= pairUpToMs;
}

/**
 * The runs of a group in its queue order [items], left to right, with the pairing rule of the walk. The seed has no part
 * in it: a per-day walk pairs from a rotated queue instead.
 */
export function formRuns(
  items: readonly ScheduleItem[],
  pairing: boolean,
  pairUpToMs: bigint,
): Run[] {
  const runs: Run[] = [];
  let at = 0;
  while (at < items.length) {
    const paired =
      pairing &&
      at + 1 < items.length &&
      pairUp(items[at], items[at + 1], pairUpToMs);
    runs.push(run(paired ? [items[at], items[at + 1]] : [items[at]]));
    at += paired ? 2 : 1;
  }
  return runs;
}

/**
 * The walk over groups that are already built. Two heaps keep a step to O(log g). [onStep] is a test seam: it is
 * null in the app, and a step is only described when it is set.
 */
export function walkGroups(
  groups: readonly WalkGroup[],
  settings: SchedulerSettings,
  onStep: ((step: WalkStep) => void) | null = null,
): readonly Run[] {
  const state = new WalkState(groups);
  const ready = new GroupHeap(state, false);
  const waiting = new GroupHeap(state, true);
  let remaining = 0;
  for (let index = 0; index < groups.length; index++) {
    remaining += groups[index].units;
    if (groups[index].units > 0) ready.push(index);
  }
  const runs: Run[] = [];
  const tuning = settings.curated;
  if (tuning === null) {
    throw new RangeError("The curated order needs its tuning");
  }
  let clock = 0n;
  while (remaining > 0) {
    // A group that aired long enough ago is ready again; the one that aired longest ago is the first to be.
    while (
      waiting.size > 0 &&
      clock - state.last[waiting.peek()] >= tuning.repeatGapMs
    ) {
      ready.push(waiting.pop());
    }
    const readyNow =
      onStep === null ? [] : ready.members().map((it) => groups[it].id);
    const relaxed = ready.size === 0;
    const chosen = relaxed ? waiting.pop() : ready.pop();
    const fixed = groups[chosen].fixed;
    const nextRun =
      fixed === null
        ? state.take(chosen, tuning.pairUpToMs)
        : fixed[state.next[chosen]++];
    runs.push(nextRun);
    remaining -= fixed === null ? nextRun.items.length : 1;
    state.last[chosen] = clock;
    const slot = slotMs(settings, nextRun);
    const passBefore = state.pass[chosen];
    state.pass[chosen] +=
      (nextRun.runtimeMs * PASS_SCALE) / BigInt(groups[chosen].weight);
    if (onStep !== null) {
      const ids = nextRun.items.map((item) => item.id);
      onStep(
        new WalkStep(
          clock,
          readyNow,
          relaxed,
          groups[chosen].id,
          ids,
          slot,
          passBefore,
          state.pass[chosen],
        ),
      );
    }
    clock += slot;
    if (state.next[chosen] < groups[chosen].units) {
      waiting.push(chosen);
    }
  }
  return runs;
}

class WalkState {
  public readonly groups: readonly WalkGroup[];
  public readonly pass: bigint[];
  public readonly last: bigint[];
  public readonly next: Int32Array;

  constructor(groups: readonly WalkGroup[]) {
    this.groups = groups;
    this.pass = new Array<bigint>(groups.length);
    this.last = new Array<bigint>(groups.length);
    this.next = new Int32Array(groups.length);
    for (let index = 0; index < groups.length; index++) {
      this.pass[index] =
        ((groups[index].key % JITTER_MS) * PASS_SCALE) /
        BigInt(groups[index].weight);
      this.last[index] = NEVER;
    }
  }

  /** The next run of group [index]: its next item, and the one after it when the two are short episodes. */
  take(index: number, pairUpToMs: bigint): Run {
    const group = this.groups[index];
    const first = group.queue[this.next[index]];
    const canPair = group.pairs && this.next[index] + 1 < group.queue.length;
    if (canPair) {
      const second = group.queue[this.next[index] + 1];
      if (pairUp(first, second, pairUpToMs)) {
        this.next[index] += 2;
        return run([first, second]);
      }
    }
    this.next[index]++;
    return run([first]);
  }

  /** True when group [a] goes before group [b] on the shared ties: smaller pass, then key, then ID bytes. */
  beforeByPass(a: number, b: number): boolean {
    const passA = this.pass[a];
    const passB = this.pass[b];
    let order: number;
    if (passA !== passB) {
      order = passA < passB ? -1 : 1;
    } else if (this.groups[a].key !== this.groups[b].key) {
      order = this.groups[a].key < this.groups[b].key ? -1 : 1;
    } else {
      order = compareIds(this.groups[a].id, this.groups[b].id);
    }
    return order < 0;
  }
}

/**
 * A binary heap of group indices. Ready groups are ordered by (pass, key, ID bytes); waiting groups by (last, pass,
 * key, ID bytes), so the first of the waiting is both the next to become ready and, when none is ready, the longest
 * gap.
 */
class GroupHeap {
  private readonly items: Int32Array;
  private currentSize = 0;

  constructor(
    private readonly state: WalkState,
    private readonly byLast: boolean,
  ) {
    this.items = new Int32Array(state.groups.length);
  }

  get size(): number {
    return this.currentSize;
  }

  peek(): number {
    return this.items[0];
  }

  /** The groups in the heap, in no order: only the test seam asks. */
  members(): readonly number[] {
    return Array.from(this.items.subarray(0, this.currentSize));
  }

  push(group: number): void {
    let at = this.currentSize++;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (!this.before(group, this.items[parent])) break;
      this.items[at] = this.items[parent];
      at = parent;
    }
    this.items[at] = group;
  }

  pop(): number {
    const top = this.items[0];
    const moved = this.items[--this.currentSize];
    let at = 0;
    let child = this.firstChild(at);
    while (child < this.currentSize && this.before(this.items[child], moved)) {
      this.items[at] = this.items[child];
      at = child;
      child = this.firstChild(at);
    }
    if (this.currentSize > 0) this.items[at] = moved;
    return top;
  }

  // The child of [at] that goes first; at or past [currentSize] when [at] is a leaf.
  private firstChild(at: number): number {
    const left = 2 * at + 1;
    return left + 1 < this.currentSize &&
      this.before(this.items[left + 1], this.items[left])
      ? left + 1
      : left;
  }

  private before(a: number, b: number): boolean {
    if (this.byLast && this.state.last[a] !== this.state.last[b]) {
      return this.state.last[a] < this.state.last[b];
    }
    return this.state.beforeByPass(a, b);
  }
}
