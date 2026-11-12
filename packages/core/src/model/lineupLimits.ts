// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** The limits of the lineup file (the Kotlin `LineupLimits.kt`). */
export const LineupLimits = {
  /** The largest lineup file the store reads or writes: 1 MiB. A bigger one is a fault, never data. */
  MAX_FILE_BYTES: 1024 * 1024,
} as const;
