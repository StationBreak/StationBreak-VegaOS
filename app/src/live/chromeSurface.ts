// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { GUIDE_COLORS, withAlpha } from "../layout/guideTheme";

/**
 * The ground of what live TV draws over the picture (Fire `chromeSurface`, feature/live ui/BannerTheme.kt, v1.0.0): the page colour at 92%
 * inside a 1 dp line with 2 dp corners, always Dark. `s` scales design pixels (two to the dp) to the screen.
 */
export function chromeSurface(s: (px: number) => number) {
  const colors = GUIDE_COLORS.dark;
  return {
    borderWidth: s(2),
    borderRadius: s(4),
    borderColor: colors.line,
    backgroundColor: withAlpha(colors.page, 0.92),
  } as const;
}
