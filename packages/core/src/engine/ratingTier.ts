// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import {
  ruleItemFoldedGenres,
  ruleItemFoldedTags,
  ruleSeriesFoldedGenres,
  ruleSeriesFoldedTags,
} from "../model/types";
import { KID_LEVEL, decisiveLevel, isKidRated } from "./episodeRating";
import { isMadeForKids } from "./kidHold";

export { decisiveLevel, isKidRated };

// Ported from RatingTier.kt. The four exclusive audience tiers of `kid-hold-6` (ADR-0028, #576). Every title is in exactly
// one; a rejection only moves it up, toward `adult`. Unrated and unknown ratings are `adult`. Frozen, with its lists, under
// `KID_HOLD_VERSION_NAME`.
//
// - `kids`: a kid rating (level ALL or 7) plus made-for-kids evidence (`isMadeForKids`), and no veto.
// - `family`: up to PG / TV-PG (level 10), not kids, no veto.
// - `teen`: PG-13 / TV-14 (levels 13 and 14), no explicit tag or adult genre.
// - `adult`: everything else: R and up, unrated, unknown, a missing series, and what a veto sent up.
export type RatingTier = "kids" | "family" | "teen" | "adult";

/** Tags that send a title to `adult` whatever its rating (folded, exact): explicit and sexual content. */
export const EXPLICIT_TAGS: readonly string[] = [
  "hentai",
  "ecchi",
  "nudity",
  "female nudity",
  "male nudity",
  "full frontal nudity",
  "nude",
  "sex",
  "sex scene",
  "explicit sex",
  "sexual content",
  "sexuality",
  "rape",
  "incest",
  "harem",
  "breast",
  "breasts",
  "erotic",
  "erotica",
  "erotic movie",
  "pornography",
  "porn",
  "softcore",
  "sexploitation",
];

/** Genres that send a title to `adult` whatever its rating (folded, exact). */
export const ADULT_GENRES: readonly string[] = [
  "adult",
  "erotic",
  "erotica",
  "hentai",
  "ecchi",
  "porn",
  "pornography",
  "sexploitation",
];

/** Tags that keep a title out of `kids` and `family` (folded, exact): gore. It can still be `teen`. */
export const GORE_TAGS: readonly string[] = [
  "gore",
  "gory",
  "splatter",
  "splatter film",
  "body horror",
  "graphic violence",
  "extreme violence",
  "torture",
  "dismemberment",
  "decapitation",
  "cannibalism",
];

const FAMILY_LEVEL = 2;
const TEEN_LEVEL = 4;

const explicitTags: ReadonlySet<string> = new Set(EXPLICIT_TAGS);
const adultGenres: ReadonlySet<string> = new Set(ADULT_GENRES);
const goreTags: ReadonlySet<string> = new Set(GORE_TAGS);

/** Whether a kid channel may take `entry`: it is in the kids tier (`ratingTierOf`). */
export function admits(entry: RuleItem, series: RuleSeries | null): boolean {
  return ratingTierOf(entry, series) === "kids";
}

/**
 * The tier of `entry`, with `series` its series from the snapshot (null when it has none or the snapshot lacks it). The
 * rating is `decisiveLevel`; tags and genres are the entry's and its known series'.
 */
export function ratingTierOf(
  entry: RuleItem,
  series: RuleSeries | null,
): RatingTier {
  const level = decisiveLevel(entry, series);
  if (level === null || explicit(entry, series)) return "adult";
  if (level <= FAMILY_LEVEL && !gory(entry, series)) {
    return level <= KID_LEVEL && isMadeForKids(entry, series)
      ? "kids"
      : "family";
  }
  return level <= TEEN_LEVEL ? "teen" : "adult";
}

function explicit(entry: RuleItem, series: RuleSeries | null): boolean {
  return (
    anyIn(explicitTags, ruleItemFoldedTags(entry)) ||
    anyIn(adultGenres, ruleItemFoldedGenres(entry)) ||
    (series !== null &&
      (anyIn(explicitTags, ruleSeriesFoldedTags(series)) ||
        anyIn(adultGenres, ruleSeriesFoldedGenres(series))))
  );
}

function gory(entry: RuleItem, series: RuleSeries | null): boolean {
  return (
    anyIn(goreTags, ruleItemFoldedTags(entry)) ||
    (series !== null && anyIn(goreTags, ruleSeriesFoldedTags(series)))
  );
}

function anyIn(set: ReadonlySet<string>, folded: readonly string[]): boolean {
  for (const value of folded) if (set.has(value)) return true;
  return false;
}
