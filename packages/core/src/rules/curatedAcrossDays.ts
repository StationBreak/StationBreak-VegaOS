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
} as const;
