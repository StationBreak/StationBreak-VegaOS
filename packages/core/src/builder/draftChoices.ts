// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { TEEN_MAX_RATING } from "../engine/lineup/channelCeilings";
import { CEILING_CHOICES, kidRank, kidsChoiceFor } from "../engine/kidHold";
import { ratingLevelOf } from "../engine/ratingMap";
import { ratingRank } from "../rules/rating";
import { RATING_TIERS } from "../rules/vocabulary";
import { keepsKidCeilings, type FamilyTier } from "./familyTier";

// Ported from the reference's `DraftChoices.kt`: what the builder offers, taken from the rating ladder and the kids
// hold so the two cannot disagree.

// The place of the highest ladder name a Teens channel may have (the PG-13 / TV-14 tier).
const TEENS_LIMIT = ratingRank(TEEN_MAX_RATING) as number;

/**
 * The rating ceilings a channel can have, lowest first: one name per tier of the ladder for a grown-up channel (`null`),
 * the kids hold's own for Tots and Kids, the ladder's up to TV-14 for Teens. "No ceiling" is not in the list.
 */
export function ratingCeilings(tier: FamilyTier | null): readonly string[] {
  if (tier !== null && keepsKidCeilings(tier)) return CEILING_CHOICES;
  const names = RATING_TIERS.map((ratings) => ratings[0]);
  return tier === null ? names : names.slice(0, TEENS_LIMIT + 1);
}

/** Whether `rating` is a ceiling `tier` may keep as it is. No ceiling never is. */
export function allowsCeiling(
  rating: string | null,
  tier: FamilyTier,
): boolean {
  if (keepsKidCeilings(tier)) {
    return rating !== null && CEILING_CHOICES.includes(rating);
  }
  const level = ratingLevelOf(rating);
  return level !== null && level <= TEENS_LIMIT;
}

/**
 * The choice of `tier`'s list that holds a channel to what `rating` held it to, never looser. A rating off every scale
 * is held to TV-14 on a Teens channel.
 */
export function ceilingFor(rating: string | null, tier: FamilyTier): string {
  if (keepsKidCeilings(tier)) return kidsChoiceFor(rating);
  const choices = ratingCeilings(tier);
  const level = ratingLevelOf(rating);
  const last = choices[choices.length - 1];
  return level === null ? last : (choices[level] ?? last);
}

/** The place of a stored ceiling in `ratingCeilings(tier)`; null when it is none or not on the ladder. */
export function ratingTier(
  rating: string | null,
  tier: FamilyTier | null,
): number | null {
  if (tier === null) return ratingRank(rating);
  const level = keepsKidCeilings(tier)
    ? kidRank(rating)
    : ratingLevelOf(rating);
  return level === null
    ? null
    : Math.min(level, ratingCeilings(tier).length - 1);
}
