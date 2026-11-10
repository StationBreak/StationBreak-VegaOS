// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `PlayOrders.kt`: the capped shuffle of one cycle (docs/rules-format.md, "The capped shuffle"), the
 * version 1 shuffle of the pool with items moved later to keep the caps and, while one group is tight, to space it.
 * Inside a group the order is the version 1 shuffle's.
 */

import { ModelError } from "../model/types";
import type { CanonicalId, ScheduleItem } from "../model/types";
import type { Caps } from "../model/schedule";
import { groupCap, groupId } from "./groupRules";
import type { GroupRules } from "./groupRules";
import { shuffle } from "./orderings";

/** The number of bits the group number takes in a `counts` key. */
const GROUP_BITS = 32n;

/** The low 32 bits of a `counts` key: the group number. */
const GROUP_MASK = 0xffff_ffffn;

/** Canonical IDs are lower-case ASCII hex, so comparing them as strings compares their bytes. */
function compareIds(a: CanonicalId, b: CanonicalId): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** The group number of [id], which is always in [map]: every item of [order] was numbered. */
function requireIndex(
  map: ReadonlyMap<CanonicalId, number>,
  id: CanonicalId,
): number {
  const index = map.get(id);
  if (index === undefined) throw new ModelError(`No group for ${id}`);
  return index;
}

/**
 * The version 1 shuffle of [pool] with [seedN], with items moved later to keep [caps] and, while one group is tight,
 * to space it. A total function of (pool, seed, caps, film-to-collection map) in `O(n log n)`.
 */
export function cappedShuffle(
  pool: readonly ScheduleItem[],
  seedN: bigint,
  caps: Caps,
  groups: GroupRules,
): readonly ScheduleItem[] {
  return new PacedWalk(shuffle(pool, seedN), caps, groups).walk();
}

/**
 * The walk of [cappedShuffle] over [order], the version 1 shuffle. Groups are numbered in group ID order, so the
 * counts order's tie-break (group ID bytes ascending) is the number; `heads` and `counts` are heaps with lazy removal.
 */
class PacedWalk {
  private readonly order: readonly ScheduleItem[];
  private readonly size: number;

  /** The group number of each place in [order]. */
  private readonly groupOf: Int32Array;
  private readonly cap: Int32Array;
  private readonly count: Int32Array;

  /** Each group's places in [order]: group g's are `members[start[g] until start[g + 1]]`. */
  private readonly members: Int32Array;
  private readonly start: Int32Array;

  /** The index in [members] of each group's head. */
  private readonly head: Int32Array;

  /** Keys: the place of a group's head in [order]. The first is the group whose head comes first. */
  private readonly heads: LongHeap;

  /** Keys: `(size - count) shl 32 or group`. The first is the group with most items left, the smaller ID on a tie. */
  private readonly counts: LongHeap;

  private last = -1;
  private run = 0;

  constructor(order: readonly ScheduleItem[], caps: Caps, rules: GroupRules) {
    const size = order.length;
    this.order = order;
    this.size = size;

    const ids: CanonicalId[] = [];
    const seen = new Set<CanonicalId>();
    for (const item of order) {
      const id = groupId(rules, item);
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
    ids.sort(compareIds);
    const number = new Map<CanonicalId, number>();
    for (let index = 0; index < ids.length; index++) {
      number.set(ids[index], index);
    }

    this.cap = new Int32Array(ids.length);
    this.count = new Int32Array(ids.length);
    this.groupOf = new Int32Array(size);
    for (let place = 0; place < size; place++) {
      const item = order[place];
      const group = requireIndex(number, groupId(rules, item));
      this.groupOf[place] = group;
      this.cap[group] = groupCap(rules, item, caps);
      this.count[group]++;
    }

    this.start = new Int32Array(ids.length + 1);
    for (let group = 0; group < ids.length; group++) {
      this.start[group + 1] = this.start[group] + this.count[group];
    }
    this.head = this.start.slice(0, ids.length);
    const filled = this.start.slice(0, ids.length);
    this.members = new Int32Array(size);
    for (let place = 0; place < size; place++) {
      this.members[filled[this.groupOf[place]]++] = place;
    }

    this.heads = new LongHeap();
    this.counts = new LongHeap();
    for (let group = 0; group < ids.length; group++) {
      this.heads.push(BigInt(this.members[this.start[group]]));
      this.counts.push(this.countKey(group));
    }
  }

  walk(): readonly ScheduleItem[] {
    const out: ScheduleItem[] = [];
    for (let step = 0; step < this.size; step++) {
      const tight = this.tightGroup(this.size - step);
      const pick =
        tight >= 0 && this.legal(tight) ? tight : this.firstLegalHead();
      out.push(this.order[this.members[this.head[pick]]]);
      this.take(pick);
    }
    return out;
  }

  private legal(group: number): boolean {
    return !(group === this.last && this.run >= this.cap[group]);
  }

  /** The group that holds more than `cap / (cap + 1)` of the [left] items, else -1. Only the first in counts can. */
  private tightGroup(left: number): number {
    while (this.counts.size > 0 && !this.isCurrentCount(this.counts.peek())) {
      this.counts.pop();
    }
    if (this.counts.size === 0) return -1;
    const group = Number(this.counts.peek() & GROUP_MASK);
    const needs =
      BigInt(this.count[group]) * BigInt(1 + this.cap[group]) >
      BigInt(this.cap[group]) * BigInt(left);
    return needs ? group : -1;
  }

  /** The first group in heads that may go on; at most two are looked at. Else the first, which gives way. */
  private firstLegalHead(): number {
    this.dropStaleHeads();
    const firstKey = this.heads.pop();
    const first = this.groupOf[Number(firstKey)];
    let pick = first;
    if (!this.legal(first)) {
      this.dropStaleHeads();
      if (this.heads.size > 0) pick = this.groupOf[Number(this.heads.peek())];
    }
    this.heads.push(firstKey);
    return pick;
  }

  private dropStaleHeads(): void {
    while (this.heads.size > 0 && !this.isCurrentHead(this.heads.peek())) {
      this.heads.pop();
    }
  }

  /** Emits [group]'s head: moves its head on and counts it, pushing the new entries. */
  private take(group: number): void {
    this.run = group === this.last ? this.run + 1 : 1;
    this.last = group;
    this.head[group]++;
    this.count[group]--;
    if (this.head[group] < this.start[group + 1]) {
      this.heads.push(BigInt(this.members[this.head[group]]));
    }
    if (this.count[group] > 0) this.counts.push(this.countKey(group));
  }

  private isCurrentHead(key: bigint): boolean {
    const place = Number(key);
    const group = this.groupOf[place];
    return (
      this.head[group] < this.start[group + 1] &&
      this.members[this.head[group]] === place
    );
  }

  private isCurrentCount(key: bigint): boolean {
    const group = Number(key & GROUP_MASK);
    return (
      this.count[group] > 0 &&
      this.size - Number(key >> GROUP_BITS) === this.count[group]
    );
  }

  private countKey(group: number): bigint {
    return (
      (BigInt(this.size - this.count[group]) << GROUP_BITS) | BigInt(group)
    );
  }
}

/** A binary min-heap of [bigint] keys: the Kotlin `LongHeap`. */
class LongHeap {
  private readonly keys: bigint[] = [];

  get size(): number {
    return this.keys.length;
  }

  peek(): bigint {
    return this.keys[0];
  }

  push(key: bigint): void {
    let at = this.keys.length;
    this.keys.push(key);
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (this.keys[parent] <= this.keys[at]) break;
      this.swap(at, parent);
      at = parent;
    }
  }

  pop(): bigint {
    const top = this.keys[0];
    const last = this.keys[this.keys.length - 1];
    this.keys.length = this.keys.length - 1;
    if (this.keys.length === 0) return top;
    this.keys[0] = last;
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= this.keys.length) break;
      if (
        child + 1 < this.keys.length &&
        this.keys[child + 1] < this.keys[child]
      ) {
        child++;
      }
      if (this.keys[at] <= this.keys[child]) break;
      this.swap(at, child);
      at = child;
    }
    return top;
  }

  private swap(a: number, b: number): void {
    const key = this.keys[a];
    this.keys[a] = this.keys[b];
    this.keys[b] = key;
  }
}
