// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { studioKey2 } from "../model/studioFold2";
import type { RuleItem, RuleSeries } from "../model/types";
import {
  ruleItemFoldedGenres,
  ruleItemFoldedStudios2,
  ruleItemFoldedTags,
  ruleSeriesFoldedGenres,
  ruleSeriesFoldedStudios2,
  ruleSeriesFoldedTags,
} from "../model/types";
import {
  animatedFamilyHolds,
  animatedFamilyHoldsForSeries,
} from "./animatedFamilySignal";
import {
  KID_LEVEL,
  decisiveLevel,
  isKidLevel,
  isKidRated,
} from "./episodeRating";
import { NameSet } from "./nameMatch";
import { ratingLevelOf } from "./ratingMap";

/**
 * The kid hold (spec 18, "The kid hold"): what a held channel will air. It is pure: it reads the entry and its series and
 * nothing else. The lists below are frozen under `KID_HOLD_VERSION_NAME`; a change to either is a new version name.
 * `kid-hold-4` matches `KID_STUDIOS` by studio fold 2 key (ADR-0026) instead of studio fold 1. `kid-hold-3` adds the
 * animated-family signal (`isAnimatedFamily`; ADR-0019 addendum). `kid-hold-5` is `kid-hold-4` plus the rule that the
 * rating of a known, rated series decides for its episodes (`decisiveRating`; ADR-0019 addendum 2026-11-13).
 * `kid-hold-6` (ADR-0028, #576) puts every title in one of four tiers (`ratingTierOf`) and holds kid channels to the kids
 * tier (`admits`, in `ratingTier.ts`): a kid rating (level ALL or 7 on the rating map) plus made-for-kids evidence, with no
 * veto. A children's rating is no longer evidence on its own; a kids tag is, next to a kid rating.
 * `kid-hold-7` (ADR-0029) moves titles only up: a family title with a violence-heavy tag or the Horror genre is teen
 * (`FAMILY_VETO_TAGS`, `FAMILY_VETO_GENRES`), and a series on the hand-kept bump list (`kidBumpList.ts`) is family, not
 * kids. The kid-studio list is unchanged (TV Tokyo was never on it).
 * `kid-hold-8` (#1078, ADR-0028 addendum 2026-11-22) adds the `explicit` tier above adult (explicit ratings, genres and tags,
 * `isExplicit`), three adult tags, and X, AO and Adults Only at level 7. What a kid channel admits is unchanged: the kids tier
 * only. `kid-hold-9` (#1088) tidies input noise before matching (`noiseTidy.ts`): a dash variant or a doubled space in a
 * rating, a tab or no-break space in a rating read for `isExplicit` (fail up), and odd spaces and dash variants in the genres
 * and tags of the tier lists. `kid-hold-10` (#987) maps the non-US ratings of the Android TV ratings XML: a rating that was
 * unknown (adult) can now be kids, family or teen, at or above its age hint (AU PG is 10). A bare age is Family at least
 * (#1006), so a bare `6` is no longer kids. Unknown and unrated stay adult. `kid-hold-11` to `kid-hold-15` read the adult-only
 * labels as Explicit (`kid-hold-11`, `-12`, then `-15` after any prefix or with a trailing parenthesis), map the boards the
 * XML lacks and cap a bare all-ages word at Family (`kid-hold-13`), read a minimum age of 17 as level 6 and tidy a dash
 * variant in `TV-Y`, `TV-G` and the like in the animated-family signal (`kid-hold-14`): an Animation and Family title rated
 * `TV\u2013Y` (en dash) was Family and is Kids, as plain `TV-Y` is.
 */

/** The name of this version of the gate lists and the rating table. */
export const KID_HOLD_VERSION_NAME = "kid-hold-15";

/**
 * The genres that mean made for children, in their spellings. Family is not one of them. The starter catalog's
 * grown-up recipes exclude exactly these, so a change here also changes the catalog and needs a new starter catalog
 * version and frozen manifest. Since `kid-hold-6` the same spellings as tags are evidence too, but only next to a kid
 * rating (`isKidRated`): a TMDb "kids" keyword never counts alone.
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
 * The kids choice that holds a channel to what `rating` held it to, never looser: the highest of `CEILING_CHOICES`
 * whose level is no higher than `rating`'s. No ceiling (null) is the top choice, and a rating the map does not know has
 * no level, which `passesKidCeiling` reads as the lowest.
 */
export function kidsChoiceFor(rating: string | null): string {
  const tier =
    rating === null ? CEILING_CHOICES.length - 1 : (kidRank(rating) ?? 0);
  return CEILING_CHOICES[Math.min(tier, CEILING_CHOICES.length - 1)];
}

/**
 * The ceilings a kids channel can be given, lowest first, each on the level `kidRank` gives it. Under `kid-hold-6` a kids
 * channel airs at most level 7, so PG airs what TV-Y7 airs; it stays for stored channels and the builder (which choices
 * to offer is a UX call, ADR-0028).
 */
export const CEILING_CHOICES: readonly string[] = ["G", "TV-Y7", "PG"];

const genreSet = new NameSet(KIDS_GENRES, new Int32Array(KIDS_GENRES.length));

// Matched by studio fold 2 key (`studioKey2`, ADR-0026) against the entry's and series' fold 2 keys, so two entries that
// differ only by a space ("BabyTV", "Baby TV") share one key, which is harmless.
const studioSet = new NameSet(
  KID_STUDIOS.map(studioKey2),
  new Int32Array(KID_STUDIOS.length),
);

/**
 * Whether `entry` is made for children (the evidence of the kids tier): one of its genres is in `KIDS_GENRES`, or one of
 * its studios is in `KID_STUDIOS`, and so, when `series` is not null, is one of the series'; or it is an animated family
 * title (`isAnimatedFamily`); or one of its or the series' tags is a `KIDS_GENRES` spelling and its decisive rating is a
 * kid one. A null `series` (a movie, an episode with no series, or one whose series the snapshot lacks) contributes
 * nothing, so such an episode matches on its own names only.
 */
export function isMadeForKids(
  entry: RuleItem,
  series: RuleSeries | null,
): boolean {
  if (anyMatch(genreSet, ruleItemFoldedGenres(entry))) return true;
  if (anyMatch(studioSet, ruleItemFoldedStudios2(entry))) return true;
  if (
    series !== null &&
    (anyMatch(genreSet, ruleSeriesFoldedGenres(series)) ||
      anyMatch(studioSet, ruleSeriesFoldedStudios2(series)))
  ) {
    return true;
  }
  if (isAnimatedFamily(entry, series)) return true;
  return (
    (anyMatch(genreSet, ruleItemFoldedTags(entry)) ||
      (series !== null && anyMatch(genreSet, ruleSeriesFoldedTags(series)))) &&
    isKidRated(entry, series)
  );
}

/**
 * Whether `series` is made for children on its own names and rating, by the same lists as `isMadeForKids`: a kids genre,
 * a kid studio, the animated-family signal on the series alone, or a kids tag next to a kid series rating. It is not a
 * hold of its own; the curation reads it for the tone of a series (spec 23).
 */
export function isSeriesMadeForKids(series: RuleSeries): boolean {
  if (anyMatch(genreSet, ruleSeriesFoldedGenres(series))) return true;
  if (anyMatch(studioSet, ruleSeriesFoldedStudios2(series))) return true;
  if (animatedFamilyHoldsForSeries(series)) return true;
  return (
    anyMatch(genreSet, ruleSeriesFoldedTags(series)) &&
    isKidLevel(kidRank(series.officialRating))
  );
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
 * The level of `rating` on the shared ladder (`ratingLevelOf`): 0 for `G`, `TV-G`, `TV-Y`; 1 for `TV-Y7`, `TV-Y7-FV` or a
 * bare age of 6 or 7; 2 for `PG`, `TV-PG`; and so on. Null is unrated or unknown: no rating, a blank one, `Approved`,
 * `NR`, or a name the map does not know.
 */
export function kidRank(rating: string | null): number | null {
  return ratingLevelOf(rating);
}

/**
 * Whether `entry`'s decisive rating (`decisiveLevel`) is within the kid ceiling `maxRating`: its level capped at 7 (null
 * is 7 too, and a ceiling with no level is the lowest, ALL). An episode of a known series is judged on the series' rating
 * when it has one (not absent, see `isRatingAbsent`), and the episode's own rating is ignored; when the series has no
 * rating, the episode is judged on its own (the Farscape guard). This deliberately departs from the rating eligibility of
 * rules-format rule 4 for a known rated series; that rule keeps the per-episode check for open and grown-up channels. A
 * series ID the snapshot lacks fails; an episode with no series ID is checked on its own rating. A kid channel also needs
 * `admits`; this narrows it to the channel's ceiling.
 */
export function passesKidCeiling(
  entry: RuleItem,
  series: RuleSeries | null,
  maxRating: string | null,
): boolean {
  const ceiling =
    maxRating === null
      ? KID_LEVEL
      : Math.min(kidRank(maxRating) ?? 0, KID_LEVEL);
  const level = decisiveLevel(entry, series);
  return level !== null && level <= ceiling;
}

function anyMatch(set: NameSet, folded: readonly string[]): boolean {
  for (let index = 0; index < folded.length; index++) {
    if (set.indicesOfFolded(folded[index]) !== null) return true;
  }
  return false;
}
