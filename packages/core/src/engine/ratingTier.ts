// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import {
  ruleItemFoldedGenres,
  ruleItemFoldedTags,
  ruleSeriesFoldedGenres,
  ruleSeriesFoldedTags,
} from "../model/types";
import { KID_LEVEL, decisiveLevel } from "./episodeRating";
import { bumpListLists } from "./kidBumpList";
import { isMadeForKids } from "./kidHold";
import { tidy } from "./noiseTidy";
import { isExplicit } from "./ratingMap";

// Ported from RatingTier.kt. The exclusive audience tiers of `kid-hold-6` (ADR-0028, #576), with the moves up of `kid-hold-7`
// (ADR-0029) and the `explicit` tier of `kid-hold-8` (ADR-0028 addendum 2026-11-22, #1078). Every title is in exactly one; a
// rejection only moves it up, toward `explicit`. Unrated and unknown ratings are `adult`. Frozen, with its lists, under
// `KID_HOLD_VERSION_NAME`. `kid-hold-7` adds moves up: a family title with a violence-heavy tag or the Horror genre is `teen`,
// and a series on the hand-kept bump list (`kidBumpList.ts`) is `family`, not `kids`.
//
// - `kids`: a kid rating (level ALL or 7) plus made-for-kids evidence (`isMadeForKids`), and no veto.
// - `family`: up to PG / TV-PG (level 10), not kids, no veto.
// - `teen`: PG-13 / TV-14 (levels 13 and 14), no explicit tag or adult genre.
// - `adult`: everything else: R and up, unrated, unknown, a missing series, and what a veto sent up.
// - `explicit` (`kid-hold-8`): an Explicit rating (`isExplicit`), genre (`EXPLICIT_TIER_GENRES`) or tag (`EXPLICIT_TIER_TAGS`)
//   on the title or its known series, anime or not. It airs on After Hours alone.
export type RatingTier = "kids" | "family" | "teen" | "adult" | "explicit";

/** The tiers in declaration order, lowest first: a tier limit admits every tier up to it. */
export const RATING_TIER_ORDER: readonly RatingTier[] = [
  "kids",
  "family",
  "teen",
  "adult",
  "explicit",
];

/** Whether `tier` is at or below `limit` in `RATING_TIER_ORDER`. */
export function tierAtMost(tier: RatingTier, limit: RatingTier): boolean {
  return RATING_TIER_ORDER.indexOf(tier) <= RATING_TIER_ORDER.indexOf(limit);
}

/**
 * Tags that send a title to `adult` whatever its rating (folded, exact): explicit and sexual content. Those that are also in
 * `EXPLICIT_TIER_TAGS` send it further, to `explicit`. `kid-hold-8` adds `sex comedy`, `teen sex comedy` and `erotic thriller`.
 */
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
  "sex comedy",
  "teen sex comedy",
  "erotic thriller",
];

/**
 * Tags that send a title to `explicit` (`kid-hold-8`, #1078; folded, exact, matched after `tidy`): the TMDb keywords of
 * explicit material and the spellings of other scrapers. The plot keywords `porn industry` and `porn star` are not here on
 * purpose, nor `ecchi`, `nudity`, `harem`, `sex`, `sex comedy`, `erotic` or `erotic thriller`, which stay `adult`.
 */
export const EXPLICIT_TIER_TAGS: readonly string[] = [
  "hentai",
  "pornography",
  "porn",
  "pornographic video",
  "pornographic animation",
  "porn films",
  "porn classic",
  "softcore",
  "sexploitation",
  "sexsploitation",
  "erotic movie",
  "erotic film",
  "erotica",
  "vintage erotica",
  "x rated",
  "explicite sex",
  "adult video",
  "x-rated",
  "explicit sex",
  "adult film",
  "18 restricted",
];

/** Genres that send a title to `explicit` (`kid-hold-8`, #1078; folded, exact). `ecchi` stays `adult`. */
export const EXPLICIT_TIER_GENRES: readonly string[] = [
  "hentai",
  "adult",
  "erotica",
  "erotic",
  "porn",
  "pornography",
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

/** The highest level of `family` (PG, TV-PG) and of `teen` (TV-14), on the rating map. */
export const FAMILY_LEVEL = 2;
export const TEEN_LEVEL = 4;

/**
 * Tags that keep a PG-or-below title out of `family` (folded, exact): violence-heavy content (#988). `murder` and `killer`
 * alone are not here. A kid-rated title with made-for-kids evidence stays `kids` (the kids rule is unchanged);
 * `decapitation` is also in `GORE_TAGS`, which already kept it out of both.
 */
export const FAMILY_VETO_TAGS: readonly string[] = [
  "mass murder",
  "decapitation",
  "child-death",
];

/**
 * Genres that keep a PG-or-below title out of `family` (folded, exact): horror (#1001). Thriller and Mystery do not. As
 * `FAMILY_VETO_TAGS`, a title that is `kids` stays `kids`.
 */
export const FAMILY_VETO_GENRES: readonly string[] = ["horror"];

const explicitTags: ReadonlySet<string> = new Set(EXPLICIT_TAGS);
const explicitTierTags: ReadonlySet<string> = new Set(EXPLICIT_TIER_TAGS);
const explicitTierGenres: ReadonlySet<string> = new Set(EXPLICIT_TIER_GENRES);
const adultGenres: ReadonlySet<string> = new Set(ADULT_GENRES);
const goreTags: ReadonlySet<string> = new Set(GORE_TAGS);
const familyVetoTags: ReadonlySet<string> = new Set(FAMILY_VETO_TAGS);
const familyVetoGenres: ReadonlySet<string> = new Set(FAMILY_VETO_GENRES);

/** Whether a kid channel may take `entry`: it is in the kids tier (`ratingTierOf`). */
export function admits(entry: RuleItem, series: RuleSeries | null): boolean {
  return ratingTierOf(entry, series) === "kids";
}

// Vega-only performance helper (#464; the Kotlin recomputes). The tier is a pure function of the entry and its series, which
// are immutable, yet every channel's pass, the planner and the day builders ask it again for every item, and on a slow device a
// pass over a whole library spent seconds in these checks. So the tier is kept per entry (as `ruleItemFoldedTags` keeps the
// folded tags), tagged with the series it was worked out for: the same entry read against another series (or none) is worked out
// again, so the result never differs from the uncached one. The names of a series are checked once per series, not once per
// episode (the flags below).
const tiers = new WeakMap<
  RuleItem,
  { readonly series: RuleSeries | null; readonly tier: RatingTier }
>();
const itemFlags = new WeakMap<RuleItem, number>();
const seriesFlags = new WeakMap<RuleSeries, number>();

// The name checks of a title, one bit each (an entry's flags are those of the entry or'd with those of its known series).
const EXPLICIT_TIER = 1;
const EXPLICIT = 2;
const GORY = 4;
const FAMILY_VETO = 8;

/**
 * The tier of `entry`, with `series` its series from the snapshot (null when it has none or the snapshot lacks it). The
 * rating is `decisiveLevel`; tags and genres are the entry's and its known series'.
 */
export function ratingTierOf(
  entry: RuleItem,
  series: RuleSeries | null,
): RatingTier {
  const held = tiers.get(entry);
  if (held !== undefined && held.series === series) return held.tier;
  const tier = tierOf(entry, series);
  tiers.set(entry, { series, tier });
  return tier;
}

function tierOf(entry: RuleItem, series: RuleSeries | null): RatingTier {
  const flags = flagsOf(entry, series);
  if ((flags & EXPLICIT_TIER) !== 0) return "explicit";
  const level = decisiveLevel(entry, series);
  if (level === null || (flags & EXPLICIT) !== 0) return "adult";
  if (level <= FAMILY_LEVEL && (flags & GORY) === 0) {
    if (
      level <= KID_LEVEL &&
      isMadeForKids(entry, series) &&
      !bumpListLists(series)
    ) {
      return "kids";
    }
    return (flags & FAMILY_VETO) !== 0 ? "teen" : "family";
  }
  return level <= TEEN_LEVEL ? "teen" : "adult";
}

// Fail up: the entry's own rating counts as well as its series', whichever decides the level.
function flagsOf(entry: RuleItem, series: RuleSeries | null): number {
  let flags = itemFlags.get(entry);
  if (flags === undefined) {
    flags =
      (isExplicit(entry.officialRating) ? EXPLICIT_TIER : 0) |
      namesFlags(ruleItemFoldedTags(entry), ruleItemFoldedGenres(entry));
    itemFlags.set(entry, flags);
  }
  if (series === null) return flags;
  let ofSeries = seriesFlags.get(series);
  if (ofSeries === undefined) {
    ofSeries =
      (isExplicit(series.officialRating) ? EXPLICIT_TIER : 0) |
      namesFlags(ruleSeriesFoldedTags(series), ruleSeriesFoldedGenres(series));
    seriesFlags.set(series, ofSeries);
  }
  return flags | ofSeries;
}

// The flags of one title's own tags and genres. Genre and tag names are tidied before the match (`kid-hold-9`, #1088): a
// no-break space or an en dash does not hide one.
function namesFlags(
  tags: readonly string[],
  genres: readonly string[],
): number {
  let flags = 0;
  for (const value of tags) {
    const name = tidy(value);
    if (explicitTierTags.has(name)) flags |= EXPLICIT_TIER;
    if (explicitTags.has(name)) flags |= EXPLICIT;
    if (goreTags.has(name)) flags |= GORY;
    if (familyVetoTags.has(name)) flags |= FAMILY_VETO;
  }
  for (const value of genres) {
    const name = tidy(value);
    if (explicitTierGenres.has(name)) flags |= EXPLICIT_TIER;
    if (adultGenres.has(name)) flags |= EXPLICIT;
    if (familyVetoGenres.has(name)) flags |= FAMILY_VETO;
  }
  return flags;
}
