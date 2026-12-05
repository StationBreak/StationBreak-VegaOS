// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ratingRank } from "../../../rules/rating";
import { ANDROID_TV_SYSTEMS } from "../../androidTvRatingSystems";
import { countryPrefix } from "../../countryRatingTables";
import { ratingLevelOf } from "../../ratingMap";

// Ported from AdultSignal.kt (`isAdultRating`), in its own file here so `titles.ts` can read it without a cycle through the lanes.

// PG-13 is rank 3 and TV-14 rank 4 on the US ladder: the lowest rank that is an adult signal on its own.
const ADULT_LADDER_RANK = 3;

// The least age a country rating may mean, unrounded, that still counts as an adult signal (PG-13 / TV-14).
const ADULT_MIN_AGE = 13;

const ADULT_COUNTRY_LEVEL = 3;

/**
 * Whether `raw` says PG-13 / TV-14 or higher, read at its YOUNGEST plausible age: this is an admission test, so a doubtful
 * rating is no signal (unlike the rating map, which reads at the oldest age to exclude). Either the US ladder names it, or it
 * has an explicit country prefix (`DE-16`) whose XML age hint, unrounded and the lowest of the systems that share the
 * spelling, is 13 or more AND whose rating-map level is 3 or more (so an owner override such as AU PG, which is 10, still
 * wins). A bare single letter, an alias other than PG13, a bare age and a list of ratings are no signal; 11 and 12 are not
 * rounded up to 13.
 */
export function isAdultRating(raw: string | null | undefined): boolean {
  // Kotlin `trim(' ')`: U+0020 only.
  const key = trimSpaces(raw ?? "").toUpperCase();
  if (key.length === 0) return false;
  const ladder = ratingRank(key);
  if (ladder !== null) return ladder >= ADULT_LADDER_RANK;
  if (key === "PG13") return true;
  return (
    countryAge(key) >= ADULT_MIN_AGE &&
    (ratingLevelOf(key) ?? -1) >= ADULT_COUNTRY_LEVEL
  );
}

function trimSpaces(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && s[start] === " ") start++;
  while (end > start && s[end - 1] === " ") end--;
  return s.slice(start, end);
}

// The lowest XML age hint of a prefixed `key` (`SE-11`), or -1 when it has no known country prefix or spelling.
function countryAge(key: string): number {
  const prefixed = countryPrefix(key);
  if (prefixed === null) return -1;
  const [code, rest] = prefixed;
  const spelling = rest.replaceAll(" ", "");
  let youngest = Number.MAX_SAFE_INTEGER;
  for (const system of ANDROID_TV_SYSTEMS) {
    if (!system.countries.includes(code)) continue;
    for (const rating of system.ratings) {
      const named = rating.names.some(
        (n) =>
          n.replaceAll(" ", "") === spelling ||
          (n.endsWith("+") ? n.slice(0, -1) : n) === spelling,
      );
      if (named) youngest = Math.min(youngest, rating.ageHint);
    }
  }
  return youngest === Number.MAX_SAFE_INTEGER ? -1 : youngest;
}
