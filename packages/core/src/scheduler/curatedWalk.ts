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

/** The saturation rule of the fair walk: a group is saturated when `units * gap` is above 3/4 of the pass. */
const SATURATED_NUM = 3n;
const SATURATED_DEN = 4n;

/** The gap of a saturated group is 3/5 of the pass divided by its turns. */
const SPREAD_NUM = 3n;
const SPREAD_DEN = 5n;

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
 * The walk over groups that are already built. Heaps keep a step to O(log g). [onStep] is a test seam: it is null in
 * the app, and a step is only described when it is set.
 *
 * [fairPassMs] is null for the version 6 walk (a group's tab advances by `runtimeMs * 6 / weight`) and the pass length
 * `L` in milliseconds for the version 7 walk (docs/rules-format.md, "The fair walk, version 7"): every group's runs are
 * [WalkGroup.fixed], its j-th run has the tab `(j * JIT + jit) / u`, and a saturated group has its own gap.
 */
export function walkGroups(
  groups: readonly WalkGroup[],
  settings: SchedulerSettings,
  onStep: ((step: WalkStep) => void) | null = null,
  fairPassMs: bigint | null = null,
): readonly Run[] {
  const tuning = settings.curated;
  if (tuning === null) {
    throw new RangeError("The curated order needs its tuning");
  }
  const state = new WalkState(groups, tuning.repeatGapMs, fairPassMs);
  const ready = new GroupHeap(state, "Pass");
  const waiting = new WaitingGroups(state);
  let remaining = 0;
  for (let index = 0; index < groups.length; index++) {
    remaining += groups[index].units;
    if (groups[index].units > 0) ready.push(index);
  }
  const runs: Run[] = [];
  let clock = 0n;
  while (remaining > 0) {
    // A group that aired long enough ago is ready again; the one that aired longest ago is the first to be.
    waiting.wake(clock, ready);
    const readyNow =
      onStep === null ? [] : ready.members().map((it) => groups[it].id);
    const relaxed = ready.size === 0;
    const chosen = relaxed ? waiting.takeLongestAgo() : ready.pop();
    const passBefore = state.passOf(chosen);
    const fixed = groups[chosen].fixed;
    const nextRun =
      fixed === null
        ? state.take(chosen, tuning.pairUpToMs)
        : fixed[state.next[chosen]++];
    runs.push(nextRun);
    remaining -= fixed === null ? nextRun.items.length : 1;
    state.last[chosen] = clock;
    const slot = slotMs(settings, nextRun);
    if (!state.fair) {
      state.pass[chosen] +=
        (nextRun.runtimeMs * PASS_SCALE) / BigInt(groups[chosen].weight);
    }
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
          state.passOf(chosen),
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

/**
 * The saturation rule of the fair walk: a group with [units] turns (`u`) in a pass of [passMs] (`L`) keeps the gap
 * [gapMs] when `u * gap <= 0.75 * L`, else the gap `0.6 * L / u`: a pool that cannot keep its gap is spread evenly
 * instead.
 */
export function fairGapMs(
  units: number,
  passMs: bigint,
  gapMs: bigint,
): bigint {
  const turns = BigInt(units);
  const saturated = turns * gapMs * SATURATED_DEN > SATURATED_NUM * passMs;
  return saturated ? (SPREAD_NUM * passMs) / (SPREAD_DEN * turns) : gapMs;
}

class WalkState {
  public readonly groups: readonly WalkGroup[];
  public readonly fair: boolean;
  public readonly pass: bigint[];
  public readonly last: bigint[];
  public readonly next: Int32Array;
  /** Each group's jitter, `key mod 5,400,000`. */
  private readonly jitter: bigint[];
  /** Each group's own repeat gap: the tuning's, or the saturation rule's in the fair walk. */
  public readonly gap: bigint[];

  constructor(
    groups: readonly WalkGroup[],
    repeatGapMs: bigint,
    fairPassMs: bigint | null,
  ) {
    this.groups = groups;
    this.fair = fairPassMs !== null;
    this.pass = new Array<bigint>(groups.length);
    this.last = new Array<bigint>(groups.length);
    this.next = new Int32Array(groups.length);
    this.jitter = new Array<bigint>(groups.length);
    this.gap = new Array<bigint>(groups.length);
    for (let index = 0; index < groups.length; index++) {
      const group = groups[index];
      this.jitter[index] = group.key % JITTER_MS;
      this.pass[index] =
        (this.jitter[index] * PASS_SCALE) / BigInt(group.weight);
      this.last[index] = NEVER;
      this.gap[index] =
        fairPassMs !== null && group.units > 0
          ? fairGapMs(group.units, fairPassMs, repeatGapMs)
          : repeatGapMs;
    }
  }

  /** The group's pass: its tab in sixths of a millisecond, or in the fair walk the numerator `j * JIT + jit`. */
  passOf(index: number): bigint {
    return this.fair
      ? BigInt(this.next[index]) * JITTER_MS + this.jitter[index]
      : this.pass[index];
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
    let passA = this.passOf(a);
    let passB = this.passOf(b);
    if (this.fair) {
      // The fractions `passA / units(a)` and `passB / units(b)`, compared exactly by cross-multiplication.
      passA *= BigInt(this.groups[b].units);
      passB *= BigInt(this.groups[a].units);
    }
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
 * What a [GroupHeap] puts first, then by (pass, key, ID bytes): the smallest pass, the earliest `last`, or the earliest
 * `last + gap`.
 */
type HeapOrder = "Pass" | "Last" | "ReadyAt";

/**
 * The groups that are waiting out their gap, in two heaps: by `last + gap` (the first to be ready again) and by `last`
 * (the one that aired longest ago, when none is ready). A group is in both, and leaves both together. With one gap for
 * every group the two orders are the same.
 */
class WaitingGroups {
  private readonly readyAgain: GroupHeap;
  private readonly longestAgo: GroupHeap;

  constructor(private readonly state: WalkState) {
    this.readyAgain = new GroupHeap(state, "ReadyAt");
    this.longestAgo = new GroupHeap(state, "Last");
  }

  push(group: number): void {
    this.readyAgain.push(group);
    this.longestAgo.push(group);
  }

  /** Moves every group whose gap is over at [clock] to [ready]. */
  wake(clock: bigint, ready: GroupHeap): void {
    while (
      this.readyAgain.size > 0 &&
      clock - this.state.last[this.readyAgain.peek()] >=
        this.state.gap[this.readyAgain.peek()]
    ) {
      const back = this.readyAgain.pop();
      this.longestAgo.remove(back);
      ready.push(back);
    }
  }

  /** The group that aired longest ago, taken out of both heaps. */
  takeLongestAgo(): number {
    const group = this.longestAgo.pop();
    this.readyAgain.remove(group);
    return group;
  }
}

/**
 * A binary heap of group indices, ordered as [order] says; ties go by (pass, key, ID bytes). It knows where each group
 * sits, so a group can be taken out of the middle.
 */
class GroupHeap {
  private readonly items: Int32Array;
  private readonly at: Int32Array;
  private currentSize = 0;

  constructor(
    private readonly state: WalkState,
    private readonly order: HeapOrder,
  ) {
    this.items = new Int32Array(state.groups.length);
    this.at = new Int32Array(state.groups.length);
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
    this.siftUp(this.currentSize++, group);
  }

  pop(): number {
    const top = this.items[0];
    this.remove(top);
    return top;
  }

  /** Takes [group], which must be in the heap, out. */
  remove(group: number): void {
    const hole = this.at[group];
    const moved = this.items[--this.currentSize];
    if (hole < this.currentSize) {
      this.siftDown(hole, moved);
      if (this.items[hole] === moved) this.siftUp(hole, moved);
    }
  }

  private place(index: number, group: number): void {
    this.items[index] = group;
    this.at[group] = index;
  }

  private siftUp(start: number, group: number): void {
    let index = start;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.before(group, this.items[parent])) break;
      this.place(index, this.items[parent]);
      index = parent;
    }
    this.place(index, group);
  }

  private siftDown(start: number, group: number): void {
    let index = start;
    let child = this.firstChild(index);
    while (child < this.currentSize && this.before(this.items[child], group)) {
      this.place(index, this.items[child]);
      index = child;
      child = this.firstChild(index);
    }
    this.place(index, group);
  }

  // The child of [index] that goes first; at or past [currentSize] when [index] is a leaf.
  private firstChild(index: number): number {
    const left = 2 * index + 1;
    return left + 1 < this.currentSize &&
      this.before(this.items[left + 1], this.items[left])
      ? left + 1
      : left;
  }

  private before(a: number, b: number): boolean {
    const keyA = this.waitKey(a);
    const keyB = this.waitKey(b);
    return keyA === keyB ? this.state.beforeByPass(a, b) : keyA < keyB;
  }

  // 0 for every group in a ready heap, so its order is the shared ties alone.
  private waitKey(group: number): bigint {
    switch (this.order) {
      case "Pass":
        return 0n;
      case "Last":
        return this.state.last[group];
      case "ReadyAt":
        return this.state.last[group] + this.state.gap[group];
    }
  }
}
