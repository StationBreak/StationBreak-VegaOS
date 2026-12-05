// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import type { SeriesState } from "../rules/rating";
import {
  isEpisodeEligible,
  isMovieEligible,
  normaliseRating,
  ratingRank,
} from "../rules/rating";
import { RATINGS } from "../rules/vocabulary";
import { ceilingRatingOf } from "./episodeRating";
import { ratingLevelOf } from "./ratingMap";

/**
 * Whether `entry` passes the rating ceiling `maxRating` (docs/rules-format.md, "Items and the pool", rule 4), where
 * `series` is the entry's series from the snapshot, or null when it has none or the snapshot lacks it.
 *
 * A null ceiling passes everything. A movie is checked on its own rating; an episode under the inheritance rule, with
 * no series at all (`state: "none"`) read as "no series rating" and a missing series (`state: "unknown"`) blocking.
 * Shared by the pool evaluator and the leftovers pool so the two cannot drift.
 *
 * With `approvedIsUnrated` (every app channel but the rules-format reference `open` policy), the ceiling reads
 * `ceilingRatingOf`: the series rating when the series is known and rated, otherwise the episode's own (`grown-up-hold-16`,
 * owner decision 2026-12-01). There is no second check of the episode's own rating. `Approved` on that one rating has no
 * rank and fails every ceiling, as `NR`, `Passed` and no rating do (`kid-hold-6`).
 *
 * That rating is read as the tier holds read it (`ratingLevelOf`, `grown-up-hold-11`, #1124): a country rating such as
 * `DE-12` or `AU-PG` passes a ceiling its mapped level is within, and an unknown or unrated one fails every ceiling (fail
 * closed). The ceiling itself is a ladder name, and a US rating has the same level on the map as its tier on the ladder.
 * Without `approvedIsUnrated` (`open`, the rules-format reference) only the US ladder reads, as `isMovieEligible` does,
 * and an episode still needs both its own rating and its series' rating.
 */
export function passesCeiling(
  entry: RuleItem,
  series: RuleSeries | null,
  maxRating: string | null,
  approvedIsUnrated = false,
): boolean {
  if (maxRating === null) return true;
  if (approvedIsUnrated && ratedApproved(entry, series)) return false;
  if (approvedIsUnrated) return passesMappedCeiling(entry, series, maxRating);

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

// The app ceiling, on the mapped level of `ceilingRatingOf`. One rating: a movie's own, an episode's series rating when the
// series is known and rated, otherwise the episode's own. A series ID the snapshot lacks fails closed.
function passesMappedCeiling(
  entry: RuleItem,
  series: RuleSeries | null,
  maxRating: string,
): boolean {
  if (!RATINGS.has(maxRating)) {
    throw new RangeError("The rating ceiling is not on the ladder");
  }
  const ceiling = ratingRank(maxRating);
  if (ceiling === null) {
    throw new RangeError("The rating ceiling is not on the ladder");
  }
  const rating = ceilingRatingOf(entry, series);
  if (rating === null) return false;
  const level = ratingLevelOf(rating);
  return level !== null && level <= ceiling;
}

// Whether the one rating `ceilingRatingOf` reads is Approved. An episode rated Approved of a series that has some other
// rating is not: the series rating is the one that counts.
function ratedApproved(entry: RuleItem, series: RuleSeries | null): boolean {
  return isApproved(ceilingRatingOf(entry, series));
}

function isApproved(rating: string | null): boolean {
  return rating !== null && normaliseRating(rating) === "Approved";
}
