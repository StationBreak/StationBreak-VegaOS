// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import type { SeriesState } from "../rules/rating";
import {
  isEpisodeEligible,
  isMovieEligible,
  normaliseRating,
} from "../rules/rating";

/**
 * Whether `entry` passes the rating ceiling `maxRating` (docs/rules-format.md, "Items and the pool", rule 4), where
 * `series` is the entry's series from the snapshot, or null when it has none or the snapshot lacks it.
 *
 * A null ceiling passes everything. A movie is checked on its own rating; an episode under the inheritance rule, with
 * no series at all (`state: "none"`) read as "no series rating" and a missing series (`state: "unknown"`) blocking.
 * Shared by the pool evaluator and the leftovers pool so the two cannot drift.
 *
 * With `approvedIsUnrated` (`kid-hold-6`, ADR-0028: every app channel but the rules-format reference `open` policy),
 * `Approved` has no rank either: an item whose effective rating, or whose known series' rating, is `Approved` fails every
 * ceiling, as `NR`, `Passed` and no rating already do.
 */
export function passesCeiling(
  entry: RuleItem,
  series: RuleSeries | null,
  maxRating: string | null,
  approvedIsUnrated = false,
): boolean {
  if (maxRating === null) return true;
  if (approvedIsUnrated && ratedApproved(entry, series)) return false;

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

// Whether the rating rule 4 reads for `entry` (its effective rating, and a known series' non-empty rating) is Approved.
function ratedApproved(entry: RuleItem, series: RuleSeries | null): boolean {
  const own = entry.officialRating;
  const alone = entry.item.kind === "Movie" || entry.item.seriesId === null;
  const seriesRating = alone ? null : (series?.officialRating ?? null);
  const effective = own === null || own === "" ? seriesRating : own;
  return isApproved(effective) || isApproved(seriesRating);
}

function isApproved(rating: string | null): boolean {
  return rating !== null && normaliseRating(rating) === "Approved";
}
