// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Which bundled file a channel's mark draws. The reference's AssetMarkLoader asks for the variant the theme needs and
// the smallest bucket that covers the 50 dp box at the screen's density, else the largest there is; a key with no bundled
// file draws initials.

import type { ImageSourcePropType } from "react-native";
import { MARK_ASSETS } from "./markAssets";
import { MARK_BOX_DP, pickMarkBucket, type MarkVariant } from "./markFiles";

/** The pixels per dp the guide family is laid out for: 1920 design pixels across a 960 dp screen (Fire TV at 1080p). */
export const MARK_DENSITY = 2;

/**
 * The image to draw for `markKey` in `variant`, or null when there is none (a custom channel, a key the app has no mark
 * for): the caller then draws the initials. Never throws.
 */
export function markSourceOf(
  markKey: string | null,
  variant: MarkVariant,
  assets: Readonly<
    Record<string, Partial<Record<MarkVariant, Record<number, unknown>>>>
  > = MARK_ASSETS,
): ImageSourcePropType | null {
  if (
    markKey === null ||
    !Object.prototype.hasOwnProperty.call(assets, markKey)
  )
    return null;
  const buckets = assets[markKey][variant];
  if (buckets === undefined) return null;
  const chosen = pickMarkBucket(
    new Set(Object.keys(buckets).map(Number)),
    MARK_BOX_DP,
    MARK_DENSITY,
  );
  return chosen === null
    ? null
    : ((buckets[chosen] as ImageSourcePropType | undefined) ?? null);
}
