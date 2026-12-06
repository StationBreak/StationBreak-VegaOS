// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { LineupDefaults, type IntRange } from "./lineupDefaults";
import { LineupEdits } from "./lineupEdits";
import { BAND_NUMBERS, type Band } from "./recipe";

/**
 * The channel numbers a viewer can pick, for features that show them (`ChannelNumbers.kt`). They come from the engine's
 * rules, so a screen never keeps its own copy of the bands.
 */
export const ChannelNumbers = {
  /** Every number a channel may have. */
  all: {
    first: LineupEdits.MIN_NUMBER,
    last: LineupEdits.MAX_NUMBER,
  } as IntRange,

  /** The numbers that belong to kids channels alone. */
  kids: BAND_NUMBERS.kids,

  /** The numbers a grown-up custom channel can have. */
  custom: LineupDefaults.CUSTOM_NUMBERS,

  /**
   * Where a number is first offered to a channel that has none: the start of the kids band for a kid channel, else the start
   * of the general band.
   */
  startFor(kid: boolean): number {
    return kid ? BAND_NUMBERS.kids.first : BAND_NUMBERS.general.first;
  },
} as const;

/**
 * The lowest band a channel may use, when a number is below what the channel airs allows (`BandNeeded`, #1097): its numbers
 * start at the value. Never the kids band (a kid channel may use any number from 1). A screen words it from the value, never
 * from a copy of the bands.
 */
export const BandNeeded = {
  /** Family stations and up (ceiling at or below PG, and Teen, and Adult). */
  family: BAND_NUMBERS.family.first,
  /** Teen stations and up. */
  teen: BAND_NUMBERS.teen.first,
  /** Adult stations, After Hours included: 100 and up. */
  general: BAND_NUMBERS.general.first,
} as const;

/** One of the three needs. */
export type BandNeededName = keyof typeof BandNeeded;

/**
 * The need the band the engine says a channel needs is (`BandNeeded.of`). It throws for "kids" (a channel never needs the kids
 * band) and for a value that is not one of the engine's bands, so a number is never offered on a guess. A caller must refuse
 * the number on a throw, never fall back to a band.
 */
export function bandNeeded(band: Band): BandNeededName {
  switch (band) {
    case "family":
      return "family";
    case "teen":
      return "teen";
    case "general":
    case "drama":
    case "genre":
    case "world":
    case "premium":
    case "seasonal":
      return "general";
    case "kids":
      throw new Error(
        "a channel never needs the kids band: a kid channel may use any number",
      );
    default:
      throw new Error(`not a band: ${String(band)}`);
  }
}
