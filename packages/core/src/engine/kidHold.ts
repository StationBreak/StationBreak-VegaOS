// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { studioKey2 } from "../model/studioFold2";
import type { RuleItem, RuleSeries } from "../model/types";
import {
  ruleItemFoldedGenres,
  ruleItemFoldedStudios2,
  ruleSeriesFoldedGenres,
  ruleSeriesFoldedStudios2,
} from "../model/types";
import { normaliseRating } from "../rules/rating";
import {
  animatedFamilyHolds,
  animatedFamilyHoldsForSeries,
} from "./animatedFamilySignal";
import { decisiveRating } from "./episodeRating";
import { NameSet } from "./nameMatch";

/**
 * The kid hold (spec 18, "The kid hold"): what a held channel will air. A held channel airs only what is made for
 * children (`isMadeForKids`) and that passes a kid rating table (`passesKidCeiling`). It is pure: it reads the entry
 * and its series and nothing else. Tags never take part. The lists below are frozen under
 * `KID_HOLD_VERSION_NAME`; a change to either is a new version name. `kid-hold-4` matches `KID_STUDIOS` by studio fold 2
 * key (ADR-0026) instead of studio fold 1. `kid-hold-3` adds the animated-family signal
 * (`isAnimatedFamily`; ADR-0019 addendum).
 */

/** The name of this version of the gate lists and the rating table. */
export const KID_HOLD_VERSION_NAME = "kid-hold-5";

/**
 * The genres that mean made for children, in their spellings. Family is not one of them. The starter catalog's
 * grown-up recipes exclude exactly these, so a change here also changes the catalog and needs a new starter catalog
 * version and frozen manifest.
 */
export const KIDS_GENRES: readonly string[] = [
  "Children",
  "Children's",
  "Children’s",
  "Childrens",
  "Kids",
  "Kid",
  "Preschool",
  "Pre-school",
];

/**
 * The studios that mean made for children. The written rule: a children's network, channel block or label whose
 * published output is made for children; a studio with grown-up or general-family output (a big film studio's main
 * label, for example) is left off. Animation studios whose features are made for children and families also count
 * (owner decision 2026-10-28), except Studio Ghibli, which is left off on purpose. Also left off on purpose: Nelvana,
 * which also co-produces general-audience work, and a big film studio's live-action label (a DreamWorks Pictures
 * label, say).
 */
export const KID_STUDIOS: readonly string[] = [
  "Nickelodeon",
  "Nickelodeon Animation Studio",
  "Nickelodeon Productions",
  "Nickelodeon Movies",
  "Nick Jr.",
  "Nick Jr",
  "Nick Jr. Productions",
  "Nicktoons",
  "Noggin",
  "Disney Junior",
  "Disney Jr.",
  "Playhouse Disney",
  "Disney Channel",
  "Disney XD",
  "Toon Disney",
  "Cartoon Network",
  "Cartoon Network Studios",
  "Cartoonito",
  "Boomerang",
  "PBS Kids",
  "PBS KIDS",
  "Sesame Workshop",
  "Children's Television Workshop",
  "CBeebies",
  "CBBC",
  "BBC Children's",
  "Treehouse TV",
  "TVOKids",
  "ABC Kids",
  "Universal Kids",
  "Sprout",
  "BabyTV",
  "Baby TV",
  "Discovery Kids",
  "Qubo",
  "Kids' WB",
  "4Kids Entertainment",
  "HiT Entertainment",
  "Walt Disney Animation Studios",
  "Walt Disney Feature Animation",
  "Disney Television Animation",
  "Pixar",
  "Pixar Animation Studios",
  "DreamWorks Animation",
  "Illumination",
  "Illumination Entertainment",
  "Blue Sky Studios",
  "Sony Pictures Animation",
  "Aardman",
  "Aardman Animations",
  "Laika",
  "Hanna-Barbera",
  "Hanna-Barbera Productions",
  "Jim Henson Company",
  "The Jim Henson Company",
  "Rankin/Bass",
  "Rankin/Bass Productions",
  "WildBrain",
  "DHX Media",
];

/**
 * The ratings that mean made for children, after `normaliseRating` (TV Parental Guidelines). Frozen under both
 * `KID_HOLD_VERSION_NAME` and `GROWN_UP_HOLD_VERSION_NAME`: a change to it is a new version name of each. The grown-up
 * gate (`dropsFromGrownUp`) is built from `isMadeForKids` and `passesKidCeiling`, so a change to either of those is a
 * new version name of both holds too.
 */
export const CHILDRENS_RATINGS: ReadonlySet<string> = new Set([
  "TV-Y",
  "TV-Y7",
  "TV-Y7-FV",
]);

/**
 * The kids choice that holds a channel to what `rating` held it to, never looser: the highest of `CEILING_CHOICES`
 * whose kid tier is no higher than `rating`'s. No ceiling (null) is PG, as `passesKidCeiling` reads it, and a rating
 * the hold does not recognise has no kid tier, which that function reads as the lowest.
 */
export function kidsChoiceFor(rating: string | null): string {
  const tier = rating === null ? TIER_PG : (kidRank(rating) ?? 0);
  return CEILING_CHOICES[Math.min(tier, CEILING_CHOICES.length - 1)];
}

/**
 * The ceilings a kids channel can be given, lowest first: one name per kid tier up to PG, the most a kids channel
 * airs (a higher ceiling is held at PG). Each name is on the tier `kidRank` gives it, so a choice means what the hold
 * does with it.
 */
export const CEILING_CHOICES: readonly string[] = ["G", "TV-Y7", "PG"];

const TIER_PG = 2;

const TIER_TV_PG = 3;

const TIER_ABOVE = 4;

const genreSet = new NameSet(KIDS_GENRES, new Int32Array(KIDS_GENRES.length));

// Matched by studio fold 2 key (`studioKey2`, ADR-0026) against the entry's and series' fold 2 keys, so two entries that
// differ only by a space ("BabyTV", "Baby TV") share one key, which is harmless.
const studioSet = new NameSet(
  KID_STUDIOS.map(studioKey2),
  new Int32Array(KID_STUDIOS.length),
);

/**
 * Whether `entry` is made for children: one of its genres is in `KIDS_GENRES`, one of its studios is in `KID_STUDIOS`,
 * or its rating is a children's one (`TV-Y`, `TV-Y7`, `TV-Y7-FV`, per the TV Parental Guidelines), and so, when
 * `series` is not null, is one of the series'; or it is an animated family title (`isAnimatedFamily`). A null `series`
 * (a movie, an episode with no series, or one whose series the snapshot lacks) contributes nothing, so such an episode
 * matches on its own names and rating only.
 */
export function isMadeForKids(
  entry: RuleItem,
  series: RuleSeries | null,
): boolean {
  if (anyMatch(genreSet, ruleItemFoldedGenres(entry))) return true;
  if (anyMatch(studioSet, ruleItemFoldedStudios2(entry))) return true;
  if (hasChildrensRating(entry, series)) return true;
  if (
    series !== null &&
    (anyMatch(genreSet, ruleSeriesFoldedGenres(series)) ||
      anyMatch(studioSet, ruleSeriesFoldedStudios2(series)))
  ) {
    return true;
  }
  return isAnimatedFamily(entry, series);
}

/**
 * Whether `series` is made for children on its own names and rating, by the same lists as `isMadeForKids`: a kids
 * genre, a kid studio, a children's rating, or the animated-family signal on the series alone. It is not a hold of its
 * own; the curation reads it for the tone of a series (spec 23).
 */
export function isSeriesMadeForKids(series: RuleSeries): boolean {
  if (anyMatch(genreSet, ruleSeriesFoldedGenres(series))) return true;
  if (anyMatch(studioSet, ruleSeriesFoldedStudios2(series))) return true;
  if (isChildrensRating(series.officialRating)) return true;
  return animatedFamilyHoldsForSeries(series);
}

/**
 * The `kid-hold-3` signal: the genres of `entry`, together with those of its known `series`, include both Animation
 * and Family, and the rating is one that means G or unrated. The rating is the effective one (the entry's own, or the
 * series' when the own is null or blank), and a known series with a rating must pass too, as `passesKidCeiling` reads
 * an episode. It passes when null or blank; or after `normaliseRating` it is `G`, `TV-G`, `TV-Y`, `TV-Y7`,
 * `TV-Y7-FV` or `Approved`; or, ASCII upper-cased and trimmed, it is `NR`, `NOT RATED` or `UNRATED`. Anything else, a
 * PG or above, a name off the ladder, fails. Tags never take part. A null `series` contributes nothing.
 */
export function isAnimatedFamily(
  entry: RuleItem,
  series: RuleSeries | null,
): boolean {
  return animatedFamilyHolds(entry, series);
}

/**
 * Whether `entry`'s rating, or the known `series`' rating, is a children's one (`CHILDRENS_RATINGS`). This is the
 * predicate behind `isMadeForKids`'s ratings rule, so the rule and this one cannot drift. A null `series` contributes
 * nothing.
 */
function hasChildrensRating(
  entry: RuleItem,
  series: RuleSeries | null,
): boolean {
  return (
    isChildrensRating(entry.officialRating) ||
    (series !== null && isChildrensRating(series.officialRating))
  );
}

function isChildrensRating(rating: string | null): boolean {
  if (rating === null) return false;
  const name = normaliseRating(rating);
  return name !== null && CHILDRENS_RATINGS.has(name);
}

/**
 * The kid tier of the rating `rating` after `normaliseRating`: 0 for `TV-Y`, `TV-G`, `G`; 1 for `TV-Y7`,
 * `TV-Y7-FV`; 2 for `PG`; 3 for `TV-PG`; 4 for any other ladder name except `Approved`. Null is unrated: no rating, a
 * blank one, `Approved`, `NR`, or a name not on the ladder.
 */
export function kidRank(rating: string | null): number | null {
  const name = rating === null ? null : normaliseRating(rating);
  switch (name) {
    case null:
    case "Approved":
      return null;
    case "TV-Y":
    case "TV-G":
    case "G":
      return 0;
    case "TV-Y7":
    case "TV-Y7-FV":
      return 1;
    case "PG":
      return TIER_PG;
    case "TV-PG":
      return TIER_TV_PG;
    default:
      return TIER_ABOVE;
  }
}

/**
 * Whether `entry` passes the kid rating table under `maxRating`, with `series` as in `isMadeForKids`. The ceiling is
 * the kid tier of `maxRating` capped at PG (a null ceiling is PG too, and one with no kid tier is the lowest tier). A
 * movie passes when its own tier exists and is within it. An episode of a known series is judged on the series' rating
 * when it has one (not absent, see `isRatingAbsent`), and the episode's own rating is ignored; when the series has no
 * rating, the episode is judged on its own (the Farscape guard). This deliberately departs from the rating eligibility
 * of rules-format rule 4 for a known rated series; that rule keeps the per-episode check for open and grown-up
 * channels. A series ID the snapshot lacks fails; an episode with no series ID is checked on its own rating.
 */
export function passesKidCeiling(
  entry: RuleItem,
  series: RuleSeries | null,
  maxRating: string | null,
): boolean {
  const ceiling =
    maxRating === null ? TIER_PG : Math.min(kidRank(maxRating) ?? 0, TIER_PG);
  if (entry.item.kind === "Movie") {
    return within(entry.officialRating, ceiling);
  }
  if (entry.item.seriesId === null) {
    return within(entry.officialRating, ceiling);
  }
  if (series === null) return false;
  return within(decisiveRating(entry, series), ceiling);
}

function within(rating: string | null, ceiling: number): boolean {
  const rank = kidRank(rating);
  return rank !== null && rank <= ceiling;
}

function anyMatch(set: NameSet, folded: readonly string[]): boolean {
  for (let index = 0; index < folded.length; index++) {
    if (set.indicesOfFolded(folded[index]) !== null) return true;
  }
  return false;
}
