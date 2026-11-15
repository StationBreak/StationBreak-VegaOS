// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";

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
