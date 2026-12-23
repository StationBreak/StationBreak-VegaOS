// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { BAND_NUMBERS } from "../engine/lineup/recipe";

// Ported from the reference's `FamilyTier.kt` (#1152).

/**
 * The cap a viewer gives a custom channel: how young its audience is. The tier IS the number band (Tots 1 to 33, Kids
 * 34 to 66, Teens 67 to 99), so nothing is stored but the number. A channel with no tier is a grown-up one.
 */
export type FamilyTier = "tots" | "kids" | "teens";

/** The numbers of each tier. */
export const TIER_NUMBERS = {
  tots: BAND_NUMBERS.kids,
  kids: BAND_NUMBERS.family,
  teens: BAND_NUMBERS.teen,
} as const;

/** True when the tier is held to the kids hold's own ceilings (G, TV-Y7, PG); Teens use the rating ladder. */
export function keepsKidCeilings(tier: FamilyTier): boolean {
  return tier !== "teens";
}

/** The tier whose band `number` is in, or null for a grown-up number or none. */
export function tierOfNumber(number: number | null): FamilyTier | null {
  if (number === null) return null;
  const found = (["tots", "kids", "teens"] as const).find(
    (tier) =>
      number >= TIER_NUMBERS[tier].first && number <= TIER_NUMBERS[tier].last,
  );
  return found ?? null;
}
