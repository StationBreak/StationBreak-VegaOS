// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import { ratingLevelOf } from "./ratingMap";

/**
 * Kid hold only; open and grown-up channels use the rating eligibility of rules-format rule 4. Which rating counts for
 * an episode of a known series, and what makes a rating absent (`kid-hold-5`, ADR-0019 addendum 2026-11-13). Both the
 * kid hold and the animated-family signal read it, so the two cannot drift. Pure. Ported from EpisodeRating.kt.
 */

/**
 * Whether a rating counts as absent: it is null, or it is empty after trimming spaces (U+0020) from both ends, the same
 * trim as `normaliseRating`. Any other character, a tab, a no-break space or an ideographic space included, makes the
 * rating present (and, being off the ladder, a rating that fails the kid table). Written without a library notion of
 * whitespace so every port reads it the same way.
 */
export function isRatingAbsent(rating: string | null): boolean {
  if (rating === null) return true;
  // Defence in depth: anything that is not text (the wire layer already refuses one) is present, so it fails the kid table.
  if (typeof rating !== "string") return false;
  for (let i = 0; i < rating.length; i++) {
    if (rating.charCodeAt(i) !== 0x20) return false;
  }
  return true;
}

/**
 * The rating that counts for an episode of a known `series`: the series' when it is present (not absent, see
 * `isRatingAbsent`), otherwise the `entry`'s own.
 */
export function decisiveRating(
  entry: RuleItem,
  series: RuleSeries,
): string | null {
  return isRatingAbsent(series.officialRating)
    ? entry.officialRating
    : series.officialRating;
}

/** The highest level of a kid rating on the shared ladder (`RATING_LEVELS`): ALL is 0, 7 is 1. */
export const KID_LEVEL = 1;

/**
 * The rating a ceiling reads for `entry` (ADR-0028 rule 4, extended to every app channel on 2026-12-01): a movie's own, or an
 * episode's own when it has no series ID; for an episode of a known `series`, the series rating when it is present (not
 * absent, see `isRatingAbsent`), otherwise the episode's own. Null when the episode's series ID is set and the snapshot has
 * no such series, so the ceiling fails closed. `decisiveLevel` reads this same value.
 */
export function ceilingRatingOf(
  entry: RuleItem,
  series: RuleSeries | null,
): string | null {
  const item = entry.item;
  if (item.kind === "Movie" || item.seriesId === null) {
    return entry.officialRating;
  }
  if (series === null) return null;
  return decisiveRating(entry, series);
}

/**
 * The rating level (`ratingLevelOf`) that decides for `entry`: the level of `ceilingRatingOf`, a movie's or a series-less
 * episode's own; for an episode of a known `series`, the series' when present, else the episode's own (`decisiveRating`,
 * `kid-hold-5`). Null when unknown, unrated, or the episode's series is missing from the snapshot (`series` is null for an
 * episode that has a series ID).
 */
export function decisiveLevel(
  entry: RuleItem,
  series: RuleSeries | null,
): number | null {
  return ratingLevelOf(ceilingRatingOf(entry, series));
}

/** Whether a rating level is a kid one (ALL or 7); an unknown level (null) is not. The one place that says so. */
export function isKidLevel(level: number | null): boolean {
  return level !== null && level <= KID_LEVEL;
}

/** Whether `entry`'s decisive rating is a kid one (ALL or 7). */
export function isKidRated(
  entry: RuleItem,
  series: RuleSeries | null,
): boolean {
  return isKidLevel(decisiveLevel(entry, series));
}
