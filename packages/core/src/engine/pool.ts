// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ScheduleItem } from "../model/types";

/**
 * What the pool evaluator works out: the items a channel's rules select, and counts about how it got there.
 *
 * `items` is the pool, in the order of the snapshot it was worked out from (canonical-ID order). Every item is a movie
 * or an episode, once. An item with a deletion time is kept: which items count for which epoch is the scheduler's
 * decision, not this one. `counts` is `PoolCounts`.
 */
export interface Pool {
  readonly items: readonly ScheduleItem[];
  readonly counts: PoolCounts;
}

/**
 * The counts that explain a pool, for the channel list and for why-is-this-channel-empty messages. They are numbers and
 * positions only: no item, series, collection, genre or tag name is in them, so a message built from them cannot leak a
 * title or a name into a log.
 *
 * Invariants:
 * - `matchedBySource.length === rules.sources.length`, and every index in `unresolvedSources` and
 *   `unresolvedExclusions` refers to the `ChannelRules` that was passed to the pool evaluator, not to any other.
 * - The number of distinct items that matched a source equals
 *   `items.size + excluded + heldOut + madeForKidsOut + filteredOut + blockedByCeiling`. Summing `matchedBySource`
 *   over-counts when sources overlap, because an item is counted for each source it matched.
 * - Under a ceiling every unknown-series episode is blocked, so `blockedByCeiling - episodesWithUnknownSeries` is the
 *   number blocked by rating alone. (With no ceiling nothing is blocked, unless the pool is kids-only: a kids-only
 *   pool applies the kid rating table even with no ceiling.)
 * - `collectionsSynced` is a pass-through of the snapshot's flag.
 *
 * `matchedBySource`: for each entry of the rules' sources, in order, how many items of the snapshot matched it (before
 * the exclusions and the ceiling); an item that matched several sources is counted for each. `excluded`: items that
 * matched a source and were then removed by an exclusion; when `unresolvedExclusions` is not empty, that is every item
 * that matched a source. `blockedByCeiling`: items that matched a source, survived the exclusions and then failed the
 * rating ceiling. `episodesWithUnknownSeries`: episodes that matched a source, survived the exclusions and passed the
 * hold (before the ceiling) whose series ID is set but has no entry in the snapshot; under a ceiling these are blocked.
 * `unresolvedSources`: 0-based indices into the rules' sources, ascending, of `collection` sources whose ID is not in
 * the snapshot's collections (libraries are not listed: a library missing from the snapshot may only not have been
 * requested). `unresolvedExclusions`: 0-based indices into the effective exclusions, ascending, of `collection`
 * exclusions whose ID is not in the snapshot's collections; while this is not empty the pool is empty (rule 3).
 * `heldOut`, `madeForKidsOut` and `filteredOut` are 0 when nothing was dropped for that reason; `filteredOut` is items
 * dropped by the rules' `filters`, before the ceiling.
 */
export interface PoolCounts {
  readonly matchedBySource: readonly number[];
  readonly excluded: number;
  readonly blockedByCeiling: number;
  readonly episodesWithUnknownSeries: number;
  readonly unresolvedSources: readonly number[];
  readonly unresolvedExclusions: readonly number[];
  readonly collectionsSynced: boolean;
  readonly heldOut: number;
  readonly madeForKidsOut: number;
  readonly filteredOut: number;
}

/**
 * Throws a `RangeError` when an unresolved source index is not a source of `matchedBySource`, which the Kotlin
 * `init { require(...) }` of `PoolCounts` does ("An unresolved source is a source").
 */
export function checkPoolCounts(counts: PoolCounts): void {
  const size = counts.matchedBySource.length;
  for (const index of counts.unresolvedSources) {
    if (!(index >= 0 && index < size)) {
      throw new RangeError("An unresolved source is a source");
    }
  }
}
