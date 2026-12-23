// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { BAND_NUMBERS, bandOf } from "../engine/lineup/recipe";

// Ported from the reference's `FamilyTier.kt` (#1152).

/**
 * The cap a viewer gives a custom channel: how young its audience is. The tier IS the number band (Tots 1 to 33, Kids
 * 34 to 66, Teens 67 to 99), so nothing is stored but the number. A channel with no tier is a grown-up one.
 */
export type FamilyTier = "tots" | "kids" | "teens";

/** The number band of each tier. */
export const TIER_BANDS = {
  tots: "kids",
  kids: "family",
  teens: "teen",
} as const;

/** The numbers of each tier. */
export const TIER_NUMBERS = {
  tots: BAND_NUMBERS[TIER_BANDS.tots],
  kids: BAND_NUMBERS[TIER_BANDS.kids],
  teens: BAND_NUMBERS[TIER_BANDS.teens],
} as const;

/** True when the tier is held to the kids hold's own ceilings (G, TV-Y7, PG); Teens use the rating ladder. */
export function keepsKidCeilings(tier: FamilyTier): boolean {
  return tier !== "teens";
}

/** The tier whose band `number` is in, or null for a grown-up number or none. */
export function tierOfNumber(number: number | null): FamilyTier | null {
  const band = number === null ? null : bandOf(number);
  if (band === "kids") return "tots";
  if (band === "family") return "kids";
  return band === "teen" ? "teens" : null;
}
