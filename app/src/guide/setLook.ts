// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Fire's `setLook` (core/ui SetLook.kt): the viewer palette's roles given The set's colours, for a screen still written against
// the palette. The band accents and the mark tint stay the viewer's.
import {
  GUIDE_COLORS,
  type GuideColors,
  type GuideTheme,
} from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";

const build = (theme: GuideTheme): GuideColors => {
  const set = SET_COLORS[theme];
  return {
    ...GUIDE_COLORS[theme],
    page: set.chassis,
    card: set.panel,
    sheet: set.sheetTop,
    textPrimary: set.textPrimary,
    textSecondary: set.textSecondary,
    line: set.seam,
    keyCapStroke: set.seam,
    nowLine: set.coralPilot,
    focusFill: set.focusAmber,
  };
};

// One object per theme, so the style caches keyed on the palette hold.
export const SET_LOOK: Readonly<Record<GuideTheme, GuideColors>> = {
  dark: build("dark"),
  light: build("light"),
};
