// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import type { SeriesState } from "../rules/rating";
import { isEpisodeEligible, isMovieEligible } from "../rules/rating";

/**
 * Whether `entry` passes the rating ceiling `maxRating` (docs/rules-format.md, "Items and the pool", rule 4), where
 * `series` is the entry's series from the snapshot, or null when it has none or the snapshot lacks it.
 *
 * A null ceiling passes everything. A movie is checked on its own rating; an episode under the inheritance rule, with
 * no series at all (`state: "none"`) read as "no series rating" and a missing series (`state: "unknown"`) blocking.
 * Shared by the pool evaluator and the leftovers pool so the two cannot drift.
 */
export function passesCeiling(
  entry: RuleItem,
  series: RuleSeries | null,
  maxRating: string | null,
): boolean {
  if (maxRating === null) return true;

  if (entry.item.kind === "Movie") {
    return isMovieEligible(entry.officialRating, maxRating);
  }

  const state: SeriesState =
    entry.item.seriesId === null
      ? { state: "none" }
      : series === null
        ? { state: "unknown" }
        : { state: "known", rating: series.officialRating };

  return isEpisodeEligible(entry.officialRating, state, maxRating);
}
