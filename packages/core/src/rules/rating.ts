/**
 * The rating ladder and the fail-closed rating filter.
 *
 * Rules come from docs/rules-format.md ("Maximum rating and the rating ladder")
 * and are pinned by docs/rules-format/vectors/rating.json.
 *
 * Fail closed: anything unrecognised has no rank and is blocked under any
 * ceiling.
 */

import { memoByString } from "../primitives/memoByString";
import { RATING_TIERS } from "./vocabulary";

interface LadderEntry {
  readonly spelling: string;
  readonly rank: number;
}

/**
 * The ladder: rank 0 (most permissive) to rank 7 (least permissive). Built from the one ladder in `./vocabulary`
 * (`RATING_TIERS`, whose names are the reader's `RATINGS`), so the names a rules file may use as a ceiling and the
 * names ranked here can never drift apart.
 */
const LADDER: ReadonlyArray<{
  readonly rank: number;
  readonly ratings: ReadonlyArray<string>;
}> = RATING_TIERS.map((ratings, rank) => ({ rank, ratings }));

/** Ladder spellings keyed by their upper-cased form. */
const LADDER_BY_KEY: ReadonlyMap<string, LadderEntry> = (() => {
  const map = new Map<string, LadderEntry>();
  for (const tier of LADDER) {
    for (const rating of tier.ratings) {
      map.set(rating.toUpperCase(), { spelling: rating, rank: tier.rank });
    }
  }
  return map;
})();

/**
 * The bases that accept one descriptor group, and the descriptors each allows,
 * in the order they must appear.
 */
const DESCRIPTOR_BASES: ReadonlyArray<{
  readonly base: string;
  readonly allowed: string;
}> = [
  { base: "TV-PG", allowed: "DLSV" },
  { base: "TV-14", allowed: "DLSV" },
  { base: "TV-MA", allowed: "LSV" },
];

/** Trim U+0020 from both ends only; no other whitespace is trimmed. */
function trimSpaces(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && s.charCodeAt(start) === 0x20) start++;
  while (end > start && s.charCodeAt(end - 1) === 0x20) end--;
  return s.slice(start, end);
}

/** Upper-case ASCII a-z only; every other character is left alone. */
function upperAscii(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out += c >= 0x61 && c <= 0x7a ? String.fromCharCode(c - 0x20) : s[i];
  }
  return out;
}

/**
 * True when `group` is a non-empty run of the characters in `allowed`, in that
 * order, each at most once.
 */
function isDescriptorGroup(group: string, allowed: string): boolean {
  if (group.length === 0) return false;
  let last = -1;
  for (const ch of group) {
    const index = allowed.indexOf(ch);
    if (index <= last) return false;
    last = index;
  }
  return true;
}

function lookupUncached(input: string): LadderEntry | null {
  const upper = upperAscii(trimSpaces(input));

  const direct = LADDER_BY_KEY.get(upper);
  if (direct !== undefined) return direct;

  for (const { base, allowed } of DESCRIPTOR_BASES) {
    const prefix = `${base}-`;
    if (upper.startsWith(prefix)) {
      const group = upper.slice(prefix.length);
      if (isDescriptorGroup(group, allowed)) {
        const entry = LADDER_BY_KEY.get(base);
        if (entry !== undefined) return entry;
      }
    }
  }

  return null;
}

/** Resolve an input to its ladder entry, or null when it has no rank. */
const lookup = memoByString(lookupUncached);

/**
 * The ladder spelling of `input`, or null when the input has no rank.
 *
 * Trims U+0020 from both ends, upper-cases ASCII a-z only, then looks the
 * result up on the ladder; failing that, a TV-PG-, TV-14- or TV-MA- rating
 * followed by one descriptor group counts as its base rating.
 */
export function normaliseRating(input: string): string | null {
  const entry = lookup(input);
  return entry === null ? null : entry.spelling;
}

/**
 * The rank of `input`, 0 to 7, or null when it has no rank (including a null
 * or undefined input).
 */
export function ratingRank(input: string | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const entry = lookup(input);
  return entry === null ? null : entry.rank;
}

const LADDER_NAMES: ReadonlySet<string> = new Set(
  LADDER.flatMap((tier) => [...tier.ratings]),
);

/**
 * The rank of the ceiling `maxRating`, which must be a ladder name in its exact spelling: a reader has already rejected
 * a file with anything else, so a different value here is a bug and throws `RangeError` instead of being read as "no
 * ceiling" (the Kotlin `requireNotNull`).
 */
function ceilingRank(maxRating: string): number {
  const rank = LADDER_NAMES.has(maxRating) ? ratingRank(maxRating) : null;
  if (rank === null)
    throw new RangeError("The rating ceiling is not on the ladder");
  return rank;
}

/**
 * Whether a movie's rating passes a ceiling.
 *
 * A null ceiling admits everything. Otherwise the ceiling must be a ladder name in its exact spelling (anything else
 * throws `RangeError`), and the rating must have a rank at or below the ceiling's rank.
 */
export function isMovieEligible(
  rating: string | null,
  maxRating: string | null,
): boolean {
  if (maxRating === null) return true;
  const ceiling = ceilingRank(maxRating);
  const rank = ratingRank(rating);
  if (rank === null) return false;
  return rank <= ceiling;
}

/** What is known of an episode's series. */
export type SeriesState =
  | { state: "known"; rating: string | null }
  | { state: "unknown" }
  | { state: "none" };

/** Null and the empty string both mean "absent". */
function isAbsent(rating: string | null): boolean {
  return rating === null || rating === "";
}

/**
 * Whether an episode passes a ceiling, per the inheritance rule.
 *
 * A null ceiling admits everything. A series not in the snapshot blocks. A
 * loose episode is checked on its own rating alone. Otherwise the episode's
 * effective rating (its own, or the series' when its own is absent) must pass,
 * and the series' rating must pass too whenever the series has one.
 */
export function isEpisodeEligible(
  own: string | null,
  series: SeriesState,
  maxRating: string | null,
): boolean {
  if (maxRating === null) return true;
  // A bad ceiling throws whatever the series is.
  ceilingRank(maxRating);

  if (series.state === "unknown") return false;
  if (series.state === "none") return isMovieEligible(own, maxRating);

  const seriesRating = series.rating;
  const effective = isAbsent(own) ? seriesRating : own;

  if (!isMovieEligible(effective, maxRating)) return false;
  if (!isAbsent(seriesRating) && !isMovieEligible(seriesRating, maxRating)) {
    return false;
  }
  return true;
}

/**
 * True when `rating` is on the ladder at or below `limit` (which must be on it); null (no rating) and unknown names are not.
 * The one "at most this rating" test: the recipe checks (`createRecipe`, `createLeftoversRecipe`) and the PG cap of
 * `channelDays.ts` both use it.
 */
export function withinLimit(rating: string | null, limit: string): boolean {
  const rank = ratingRank(rating);
  const top = ratingRank(limit);
  if (top === null) throw new Error("Required value was null.");
  return rank !== null && rank <= top;
}
