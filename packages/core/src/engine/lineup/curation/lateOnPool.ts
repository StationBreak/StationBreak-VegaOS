// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { titleWeightsOf, type TitleWeights } from "../../../model/schedule";
import {
  scheduleItemGroupId,
  type CanonicalId,
  type RuleSnapshot,
  type ScheduleItem,
} from "../../../model/types";
import type { CurationChannel, Homes } from "./curation";
import { CurationDefaults } from "./curationDefaults";
import { anchoredGroups, wantsAdultSignal } from "./adultSignal";
import { admits } from "./curationLanes";
import { Titles, type Title } from "./titles";

/**
 * What a channel switched on after the curation's basis was taken airs until the next boundary: `items` in pool order,
 * the titles it `homed` (those no basis channel homes) and each title's `weights`. Ported from LateOnPool.kt.
 */
export interface LateOnPool {
  readonly items: readonly ScheduleItem[];
  readonly homed: ReadonlySet<CanonicalId>;
  readonly weights: TitleWeights;
}

/**
 * The pool of `channel` as it airs when it is switched on in the middle of a day, from the basis `homes` (null when no
 * channel was curated). The basis is frozen, so the channel takes no home from it; it airs:
 * - every title no basis channel homes, as its own, at the weight of a home;
 * - every title a basis channel homes, as a guest, at the weight of a guest (no entry: weight 1), unless a title made
 *   for kids would guest on a grown-up channel. (A kid channel airs every title of its pool, as a curated one does:
 *   its pool is already held to kid content.)
 * The anime rule holds for every title, as in the curation (an anime-only channel keeps only anime, any other grown-up
 * channel but After Hours drops it).
 *
 * The tone test and the guest cap of a curated guest are not applied: both are measured against a channel's home
 * hours, and this channel has none, so the curated rules would leave it empty. At the boundary the curation runs over
 * the new on-set and the channel gets its real homes.
 */
export function lateOnPool(
  snapshot: RuleSnapshot,
  channel: CurationChannel,
  homes: Homes | null,
): LateOnPool {
  const pool = channel.pool;
  const titles = Titles.of(snapshot, pool);
  const anchored = anchoredGroups(snapshot, channel, pool);
  const items: ScheduleItem[] = [];
  const homed = new Set<CanonicalId>();
  const weights = new Map<CanonicalId, number>();
  for (const item of pool) {
    const group = scheduleItemGroupId(item);
    const title = titles.get(group);
    // A title the snapshot does not hold cannot be judged: it stays, as it did before the guests, unless the channel asks for an
    // adult signal, which it cannot show (fail closed).
    if (!kept(channel, title, anchored)) continue;
    if (homes === null || homes.homeOf(group) === null) {
      items.push(item);
      homed.add(group);
      weights.set(group, CurationDefaults.WEIGHT_HOME);
    } else if (title !== undefined && mayGuest(channel, title)) {
      // A guest weighs 1, the weight of a title with no entry, so it gets none (as the curated pools do).
      items.push(item);
    }
  }
  return { items, homed, weights: titleWeightsOf(weights) };
}

// Whether the channel keeps a pool item of `title` (undefined: the snapshot lacks it).
function kept(
  channel: CurationChannel,
  title: Title | undefined,
  anchored: ReadonlySet<CanonicalId>,
): boolean {
  return title === undefined
    ? !wantsAdultSignal(channel.recipe)
    : admits(channel, title, anchored);
}

// A title made for kids never guests on a grown-up channel (the anime rule is checked for every title).
function mayGuest(channel: CurationChannel, title: Title): boolean {
  return channel.kid || !title.madeForKids;
}
