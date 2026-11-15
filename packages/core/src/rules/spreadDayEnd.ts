// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * Format version 5, the spread day end (docs/adr/0027-v5-release-rule.md; docs/rules-format.md): a file that says 5
 * spreads the time left at the end of a broadcast day through the day as station breaks, and matches studios under
 * studio fold 2 as a format 4 file does; a file that says 1 to 4 gathers that time at the end. A behaviour version, not
 * a feature version: it adds no field, and `requiredVersion` never reports it. Ported from SpreadDayEnd.kt.
 */
export const SPREAD_DAY_END = {
  /** The first format version that spreads the day's leftover time as station breaks. */
  FORMAT_VERSION: 5,
} as const;
