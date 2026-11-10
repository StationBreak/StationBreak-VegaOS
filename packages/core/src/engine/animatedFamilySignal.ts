// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import { ruleItemFoldedGenres, ruleSeriesFoldedGenres } from "../model/types";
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
  const own = entry.officialRating;
  const seriesRating = series === null ? null : series.officialRating;
  const effective = own === null || isBlank(own) ? seriesRating : own;
  return ratingPasses(effective) && ratingPasses(seriesRating);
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
  if (rating === null || isBlank(rating)) return true;
  const name = normaliseRating(rating);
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

// Kotlin's `Char.isWhitespace`: the Unicode space separators except the non-breaking ones (U+00A0, U+2007, U+202F),
// the line and paragraph separators, tab, line feed, vertical tab, form feed, carriage return and U+001C to U+001F. A
// fixed table, not the platform's `\s`, which takes the non-breaking spaces too.
const WHITESPACE_RANGES: readonly (readonly [number, number])[] = [
  [0x0009, 0x000d],
  [0x001c, 0x001f],
  [0x0020, 0x0020],
  [0x1680, 0x1680],
  [0x2000, 0x2006],
  [0x2008, 0x200a],
  [0x2028, 0x2029],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
];

function isWhitespace(code: number): boolean {
  for (const [low, high] of WHITESPACE_RANGES) {
    if (code >= low && code <= high) return true;
  }
  return false;
}

/** Kotlin's `String.isBlank()`: every code unit is whitespace. */
function isBlank(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    if (!isWhitespace(text.charCodeAt(i))) return false;
  }
  return true;
}

/** Kotlin's `String.trim()`: both ends lose their whitespace, by the same table. */
function trimWhitespace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isWhitespace(text.charCodeAt(start))) start++;
  while (end > start && isWhitespace(text.charCodeAt(end - 1))) end--;
  return text.slice(start, end);
}
