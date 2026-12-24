// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's words for a family channel's tier, and for a change it refuses.

import type { BuildRefusal, FamilyTier } from "@stationbreak/core";
import { noNumberText } from "./channelsModel";

export const TIER_NAMES = {
  tots: "Tots",
  kids: "Kids",
  teens: "Teens",
} as const;

/** Why there is no number left for a channel of `tier` (Fire `bandFullMessage`). */
export const bandFullLine = (tier: FamilyTier | null): string =>
  tier === null
    ? noNumberText()
    : `No free ${TIER_NAMES[tier]} number; free one up in Channels`;

// What the name step says of a change the builder refuses.
export function refusalLine(reason: BuildRefusal): string {
  if (reason.kind === "invalid") {
    if (reason.problem === "nameEmpty") return "Give the channel a name.";
    if (reason.problem === "nameTooLong") return "That name is too long.";
    if (reason.problem === "noSources") return "Choose at least one source.";
    if (reason.problem === "tooManySources") return "Too many sources.";
  }
  if (reason.kind === "kidsBandFull") return bandFullLine("tots");
  if (reason.kind === "tierBandFull") return bandFullLine(reason.tier);
  return "Couldn't save the channel. Try again.";
}
