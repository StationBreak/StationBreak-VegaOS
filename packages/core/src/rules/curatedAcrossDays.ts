// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * Format version 6, curated passes (reference docs/adr/0034-curated-passes-format-6.md). A `curated` channel in a file
 * that says 6 plays passes of its pool when the pass is more than 1.5 epochs long; every other mode, and a short pool,
 * lay out as in version 5. A behaviour version, like 5: it adds no field, and `requiredVersion` never reports it.
 * Ported from CuratedAcrossDays.kt.
 */
export const CURATED_ACROSS_DAYS = {
  /** The first format version that plays `curated` in passes. */
  FORMAT_VERSION: 6,
  /**
   * The writer gate (ADR-0034, Versioning): every new rules is written at `FORMAT_VERSION`, in every ordering mode, and
   * a channel that passed the move test was moved to it once. Format 7 (`fairWalk.ts`) moved every channel on after that.
   */
  WRITES_FORMAT_6: true,
} as const;
