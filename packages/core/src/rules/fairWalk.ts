// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * Format version 7, the fair curated walk (reference docs/adr/0035-curated-fair-walk-format-7.md). A `curated` channel
 * in a file that says 7 plays the passes of version 6 with another walk: a group's tab is the fraction of its own runs
 * already played, and a group that cannot keep the repeat gap in a pass has a gap it can keep. A behaviour version,
 * like 5 and 6: it adds no field, and `requiredVersion` never reports it. Ported from FairWalk.kt.
 */
export const FAIR_WALK = {
  /** The first format version that plays `curated` passes with the fair walk. */
  FORMAT_VERSION: 7,
  /**
   * The writer gate: every new rules is written at `FORMAT_VERSION`, and a channel at 1 to 6 that passes the move test
   * (`atFormat7`) moves to it once.
   */
  WRITES_FORMAT_7: true,
} as const;
