// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `Orderings.kt`: the order a channel plays its pool in (docs/rules-format.md, "Ordering"; spec 08, Unit 2).
 *
 * Every order comes from hash keys and a total sort, so no step uses a random-number stream or a bounded integer, and
 * the result does not depend on the order the pool is given in. Canonical IDs are 32 lower-case ASCII hex characters,
 * so comparing them as strings is comparing their bytes, unsigned.
 */

import {
  FilmCollections,
  ModelError,
  scheduleItemGroupId,
} from "../model/types";
import type { CanonicalId, ScheduleItem } from "../model/types";
import { TITLE_WEIGHTS_NONE } from "../model/schedule";
import type { Caps } from "../model/schedule";
import { fnv1a64 } from "../primitives/fnv1a64";
import { splitmix64 } from "../primitives/splitmix64";
import { groupCap, groupId, groupKind } from "./groupRules";
import type { GroupRules } from "./groupRules";

const ASCII = new TextEncoder();

const YEAR_DIGITS = 4;
const SEASON_CLASS_REGULAR = 0;
const SEASON_CLASS_SPECIALS = 1;
const SEASON_CLASS_MISSING = 2;

/** The rules with no collections at all and every weight 1: what the two-argument groups walk of Kotlin uses. */
const DEFAULT_GROUP_RULES: GroupRules = {
  films: FilmCollections.of(new Map<CanonicalId, CanonicalId>()),
  weights: TITLE_WEIGHTS_NONE,
};

/** A canonical ID's 32 ASCII bytes, which are its code units. */
function idBytes(id: CanonicalId): Uint8Array {
  return ASCII.encode(id);
}

/** The natural order of two canonical IDs: code unit by code unit, which is Kotlin's `String.compareTo`. */
function compareIds(a: CanonicalId, b: CanonicalId): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** The order of two 64-bit keys, compared as unsigned numbers: both are always held in 0 to 2^64 - 1. */
function compareKeys(a: bigint, b: bigint): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** The `shuffle` key of [id]: `splitmix64(seedN + fnv1a64(idBytes))`, wrapping modulo 2^64. */
export function shuffleKey(seedN: bigint, id: CanonicalId): bigint {
  return splitmix64(BigInt.asUintN(64, seedN + fnv1a64(idBytes(id))));
}

/**
 * The `shuffle` order of [pool] for the epoch seed [seedN]: ascending by [shuffleKey], compared as unsigned 64-bit
 * numbers, with a tie going to the smaller canonical ID bytes. A tie needs two IDs with the same `fnv1a64`, because
 * `splitmix64` is a bijection.
 *
 * Removing an item leaves the others in the same relative order, because a key depends only on the seed and the item.
 */
export function shuffle(
  pool: readonly ScheduleItem[],
  seedN: bigint,
): readonly ScheduleItem[] {
  const keyed = pool.map((item) => ({ key: shuffleKey(seedN, item.id), item }));
  keyed.sort(
    (a, b) => compareKeys(a.key, b.key) || compareIds(a.item.id, b.item.id),
  );
  return keyed.map((pair) => pair.item);
}

/**
 * The `chronological` order of [pool]: ascending by [chronologicalKey]. The key is a total order, because its last part
 * is the canonical ID.
 */
export function chronological(
  pool: readonly ScheduleItem[],
): readonly ScheduleItem[] {
  return [...pool].sort(chronologicalKey);
}

/**
 * The `chronological` key, compared from left to right:
 * 1. the undated flag (a dated item first);
 * 2. the date, as text; an undated item's date part is equal to every other undated item's;
 * 3. the group ID, `seriesId ?: id`;
 * 4. the season number, a missing one after every present one; two missing seasons tie;
 * 5. the episode number, the same way;
 * 6. the canonical ID bytes.
 */
export function chronologicalKey(a: ScheduleItem, b: ScheduleItem): number {
  const dateA = dateOf(a);
  const dateB = dateOf(b);
  if ((dateA === null) !== (dateB === null)) return dateA === null ? 1 : -1;
  if (dateA !== null && dateB !== null && dateA !== dateB) {
    return dateA < dateB ? -1 : 1;
  }
  const groupA = scheduleItemGroupId(a);
  const groupB = scheduleItemGroupId(b);
  if (groupA !== groupB) return compareIds(groupA, groupB);
  if (a.seasonNumber !== b.seasonNumber) {
    return compareMissingLast(a.seasonNumber, b.seasonNumber);
  }
  if (a.episodeNumber !== b.episodeNumber) {
    return compareMissingLast(a.episodeNumber, b.episodeNumber);
  }
  return compareIds(a.id, b.id);
}

/**
 * The order of the items inside one `randomInOrder` group: **the numbering decides, not the air date**, compared from
 * left to right:
 * 1. the season class: a regular season (1 or more) is 0, specials (season 0) are 1, a missing season is 2, so
 *    specials play after the last season and a missing season after the specials;
 * 2. the season number;
 * 3. the episode number, a missing one last; two missing episodes tie;
 * 4. the undated flag (a dated item first);
 * 5. the date, as text (an undated item's date part is equal to every other undated item's);
 * 6. the canonical ID bytes.
 */
export function inGroupKey(a: ScheduleItem, b: ScheduleItem): number {
  const classA = seasonClass(a);
  const classB = seasonClass(b);
  if (classA !== classB) return classA < classB ? -1 : 1;
  if (a.seasonNumber !== b.seasonNumber) {
    return compareMissingLast(a.seasonNumber, b.seasonNumber);
  }
  if (a.episodeNumber !== b.episodeNumber) {
    return compareMissingLast(a.episodeNumber, b.episodeNumber);
  }
  const dateA = dateOf(a);
  const dateB = dateOf(b);
  if ((dateA === null) !== (dateB === null)) return dateA === null ? 1 : -1;
  if (dateA !== null && dateB !== null && dateA !== dateB) {
    return dateA < dateB ? -1 : 1;
  }
  return compareIds(a.id, b.id);
}

/**
 * The order of the films inside a collection group (Rotation): the undated flag (a dated item first), the date, as
 * text, then the canonical ID bytes.
 */
export function releaseKey(a: ScheduleItem, b: ScheduleItem): number {
  const dateA = dateOf(a);
  const dateB = dateOf(b);
  if ((dateA === null) !== (dateB === null)) return dateA === null ? 1 : -1;
  if (dateA !== null && dateB !== null && dateA !== dateB) {
    return dateA < dateB ? -1 : 1;
  }
  return compareIds(a.id, b.id);
}

function seasonClass(item: ScheduleItem): number {
  const season = item.seasonNumber;
  if (season === null) return SEASON_CLASS_MISSING;
  if (season === 0) return SEASON_CLASS_SPECIALS;
  return season >= 1 ? SEASON_CLASS_REGULAR : SEASON_CLASS_MISSING;
}

/** One group: a series, a collection of films, or a movie (or a series-less episode) on its own. */
export interface OrderGroup {
  readonly groupId: CanonicalId;
  /** `splitmix64(seed + fnv1a64(groupIdBytes))`, with the channel seed. */
  readonly key: bigint;
  /**
   * The group's items in [inGroupKey] order, the numbering deciding; the films of a collection group (Rotation) in
   * [releaseKey] order.
   */
  readonly items: readonly ScheduleItem[];
}

/**
 * The `randomInOrder` key of the group [group]: `splitmix64(seed + fnv1a64(groupIdBytes))`. It uses the **channel
 * seed**, not `seed_n`, so the order of the groups, and so the walk, is the same on every day.
 */
export function groupKey(seed: bigint, group: CanonicalId): bigint {
  return splitmix64(BigInt.asUintN(64, seed + fnv1a64(idBytes(group))));
}

/**
 * The Kotlin `Orderings.groups`: the groups of [pool] in key order, ascending by [groupKey] as unsigned numbers, a tie
 * to the smaller group ID bytes. Each group's items are in [inGroupKey] order (season class, season, episode, then date
 * and ID); a collection's films are in [releaseKey] order. Without [rules] every item is grouped by its series or on
 * its own, which is the two-argument walk.
 */
export function orderingGroups(
  pool: readonly ScheduleItem[],
  seed: bigint,
  rules: GroupRules = DEFAULT_GROUP_RULES,
): readonly OrderGroup[] {
  const byGroup = new Map<CanonicalId, ScheduleItem[]>();
  for (const item of pool) {
    const id = groupId(rules, item);
    const held = byGroup.get(id);
    if (held === undefined) {
      byGroup.set(id, [item]);
    } else {
      held.push(item);
    }
  }

  const built: OrderGroup[] = [];
  for (const [id, items] of byGroup) {
    const inGroup =
      groupKind(rules, items[0]) === "Collection" ? releaseKey : inGroupKey;
    built.push({
      groupId: id,
      key: groupKey(seed, id),
      items: [...items].sort(inGroup),
    });
  }

  built.sort(
    (a, b) => compareKeys(a.key, b.key) || compareIds(a.groupId, b.groupId),
  );
  return built;
}

/**
 * The `randomInOrder` walk of one cycle, as **turns**. In each round, every group in key order takes up to
 * [blockLength] of its next items as one turn; a group with fewer left gives a short turn, and a used-up group is
 * skipped. The cycle ends when every group is used up (the walk then restarts from the beginning, which is the next
 * cycle). One turn is one run.
 */
export function randomInOrderTurns(
  pool: readonly ScheduleItem[],
  seed: bigint,
  blockLength: number,
): readonly (readonly ScheduleItem[])[] {
  if (blockLength < 1) throw new ModelError("A run is at least one item");
  return turns(orderingGroups(pool, seed), pool.length, (group, from) =>
    Math.min(group.items.length, from + blockLength),
  );
}

/**
 * The Rotation walk of one cycle: the `randomInOrder` walk with each group's own turn length, `GroupRules.cap` of
 * [caps], and with the films of a collection as one group. The channel seed keys the groups, so the walk is the same
 * every day.
 *
 * A turn ends before the item that would make its run longer than [epochMs]; the group's next turn continues from that
 * item, so its place is kept. A turn always holds at least one item.
 */
export function rotationTurns(
  pool: readonly ScheduleItem[],
  seed: bigint,
  caps: Caps,
  rules: GroupRules,
  epochMs: bigint,
): readonly (readonly ScheduleItem[])[] {
  return turns(orderingGroups(pool, seed, rules), pool.length, (group, from) =>
    endOfRotationTurn(
      group.items,
      from,
      groupCap(rules, group.items[0], caps),
      epochMs,
    ),
  );
}

/** The end (exclusive) of the turn that starts at [from]: up to [cap] items that fit in [epochMs], at least one. */
function endOfRotationTurn(
  items: readonly ScheduleItem[],
  from: number,
  cap: number,
  epochMs: bigint,
): number {
  const limit = Math.min(items.length, from + cap);
  let to = from + 1;
  let runtimeMs = items[from].runtimeMs;
  while (to < limit && runtimeMs + items[to].runtimeMs <= epochMs) {
    runtimeMs += items[to].runtimeMs;
    to++;
  }
  return to;
}

/** The walk: in each round every group with items left takes a turn, which ends at [endOfTurn] (exclusive). */
function turns(
  groups: readonly OrderGroup[],
  size: number,
  endOfTurn: (group: OrderGroup, from: number) => number,
): readonly (readonly ScheduleItem[])[] {
  const taken = groups.map(() => 0);
  const result: ScheduleItem[][] = [];
  let remaining = size;
  while (remaining > 0) {
    for (let index = 0; index < groups.length; index++) {
      const group = groups[index];
      const from = taken[index];
      if (from >= group.items.length) continue;
      const to = endOfTurn(group, from);
      result.push(group.items.slice(from, to));
      taken[index] = to;
      remaining -= to - from;
    }
  }
  return result;
}

/**
 * The `inOrder` order of one cycle: every group (a series, or a film or series-less episode alone; no collections)
 * played start to finish in [inGroupKey] order, the groups ordered by:
 * 1. the undated flag (a group with no dated item last);
 * 2. the date of the group's first *dated* item in its own order, as text;
 * 3. the group ID bytes.
 *
 * It uses no seed and no caps.
 */
export function inOrder(
  pool: readonly ScheduleItem[],
): readonly ScheduleItem[] {
  const byGroup = new Map<CanonicalId, ScheduleItem[]>();
  for (const item of pool) {
    const id = scheduleItemGroupId(item);
    const held = byGroup.get(id);
    if (held === undefined) {
      byGroup.set(id, [item]);
    } else {
      held.push(item);
    }
  }

  const built: {
    readonly groupId: CanonicalId;
    readonly firstDate: string | null;
    readonly items: readonly ScheduleItem[];
  }[] = [];
  for (const [id, items] of byGroup) {
    const sorted = [...items].sort(inGroupKey);
    let firstDate: string | null = null;
    for (const item of sorted) {
      const date = dateOf(item);
      if (date !== null) {
        firstDate = date;
        break;
      }
    }
    built.push({ groupId: id, firstDate, items: sorted });
  }

  built.sort((a, b) => {
    if ((a.firstDate === null) !== (b.firstDate === null)) {
      return a.firstDate === null ? 1 : -1;
    }
    if (
      a.firstDate !== null &&
      b.firstDate !== null &&
      a.firstDate !== b.firstDate
    ) {
      return a.firstDate < b.firstDate ? -1 : 1;
    }
    return compareIds(a.groupId, b.groupId);
  });

  return built.flatMap((group) => group.items);
}

/** The `randomInOrder` order of one cycle: the turns of [randomInOrderTurns], one after the other. */
export function randomInOrder(
  pool: readonly ScheduleItem[],
  seed: bigint,
  blockLength: number,
): readonly ScheduleItem[] {
  return randomInOrderTurns(pool, seed, blockLength).flatMap((turn) => turn);
}

/**
 * The date part of the chronological key: the premiere date (a UTC calendar date `YYYY-MM-DD`), else the production
 * year zero-padded to four digits as `YYYY-01-01`, else null (undated).
 */
export function dateOf(item: ScheduleItem): string | null {
  if (item.premiereDate !== null) return item.premiereDate;
  if (item.productionYear === null) return null;
  return `${String(item.productionYear).padStart(YEAR_DIGITS, "0")}-01-01`;
}

/** A missing value sorts after every present one; two missing values tie. */
function compareMissingLast(a: number | null, b: number | null): number {
  if (a === null) return 1;
  if (b === null) return -1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}
