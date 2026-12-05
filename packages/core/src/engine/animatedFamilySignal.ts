// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import { ruleItemFoldedGenres, ruleSeriesFoldedGenres } from "../model/types";
import { trimWhitespace } from "../model/kotlinText";
import { decisiveRating, isRatingAbsent } from "./episodeRating";
import { tidy } from "./noiseTidy";
import { normaliseRating } from "../rules/rating";

/** The distance from an ASCII capital to its small letter, `'a' - 'A'`. */
const ASCII_CASE_OFFSET = 0x20;

/**
 * The animated-family signal of `kid-hold-3` (ADR-0019 addendum), behind `isAnimatedFamily` of the kid hold. Pure: it
 * reads the folded genres and the ratings and nothing else. Its lists are frozen under `KID_HOLD_VERSION_NAME`.
 */

/** The two folded genre names the signal needs together. Pinned under both hold versions. */
export const GENRE_ANIMATION = "animation";

export const GENRE_FAMILY = "family";

/** The ladder names the signal accepts, besides a null, blank or unrated spelling. Pinned under both versions. */
export const RATINGS: ReadonlySet<string> = new Set([
  "G",
  "TV-G",
  "TV-Y",
  "TV-Y7",
  "TV-Y7-FV",
  "Approved",
]);

/** The spellings of unrated, after ASCII upper-casing and trimming. Pinned under both hold versions. */
export const UNRATED_SPELLINGS: ReadonlySet<string> = new Set([
  "NR",
  "NOT RATED",
  "UNRATED",
]);

/** The signal on `entry` and its known `series` (see `isAnimatedFamily` in the kid hold). */
export function animatedFamilyHolds(
  entry: RuleItem,
  series: RuleSeries | null,
): boolean {
  const seriesGenres = series === null ? null : ruleSeriesFoldedGenres(series);
  if (!genresHold(ruleItemFoldedGenres(entry), seriesGenres)) return false;
  // kid-hold-5: a known series' rating decides when present and the entry's own is ignored; a known series with no
  // rating leaves the entry's own to decide (the Farscape guard).
  const decisive =
    series === null ? entry.officialRating : decisiveRating(entry, series);
  return ratingPasses(decisive);
}

/** The signal on `series` alone. */
export function animatedFamilyHoldsForSeries(series: RuleSeries): boolean {
  return (
    genresHold(ruleSeriesFoldedGenres(series), null) &&
    ratingPasses(series.officialRating)
  );
}

function genresHold(
  genres: readonly string[],
  more: readonly string[] | null,
): boolean {
  const animated =
    contains(genres, GENRE_ANIMATION) ||
    (more !== null && contains(more, GENRE_ANIMATION));
  return (
    animated &&
    (contains(genres, GENRE_FAMILY) ||
      (more !== null && contains(more, GENRE_FAMILY)))
  );
}

function contains(folded: readonly string[], name: string): boolean {
  for (let index = 0; index < folded.length; index++) {
    if (folded[index] === name) return true;
  }
  return false;
}

function ratingPasses(rating: string | null): boolean {
  if (rating === null || isRatingAbsent(rating)) return true;
  // Tidied as the rating map tidies (a dash variant is `-`), so `TV\u2013Y` reads as `TV-Y` (kid-hold-14, #1006); the published
  // ladder itself stays ASCII-only.
  const name = normaliseRating(tidy(rating, false));
  // trimWhitespace below only matches the NR spellings (kept from kid-hold-3); it never decides absent.
  if (name !== null) return RATINGS.has(name);
  return UNRATED_SPELLINGS.has(upperAscii(trimWhitespace(rating)));
}

function upperAscii(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out +=
      code >= 0x61 && code <= 0x7a
        ? String.fromCharCode(code - ASCII_CASE_OFFSET)
        : text[i];
  }
  return out;
}
