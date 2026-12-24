// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's words for a family channel's tier.

import type { FamilyTier } from "@stationbreak/core";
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
