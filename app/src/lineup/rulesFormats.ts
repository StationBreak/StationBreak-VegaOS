// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { Lineup } from "@stationbreak/core";

// The Fire app's `RulesFormats` (core/domain/lineup/RulesFormats.kt): how many rules of a lineup are at each format. Counts
// only, so they can be logged.

/** `v1` to `v7`: the rules files at that format (a starter's previous rules count too). */
export function rulesFormats(lineup: Lineup): Record<string, number> {
  const counts = { v1: 0, v2: 0, v3: 0, v4: 0, v5: 0, v6: 0, v7: 0 };
  for (const { source } of lineup.channels) {
    // A starter has previous rules too; leftovers and unusable channels have none.
    const rules =
      "previousRules" in source
        ? [source.rules, source.previousRules]
        : "rules" in source
          ? [source.rules]
          : [];
    for (const r of rules) {
      if (r !== null) counts[`v${r.formatVersion}` as keyof typeof counts] += 1;
    }
  }
  return counts;
}
