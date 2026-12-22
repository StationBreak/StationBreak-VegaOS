// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { GUIDE_COLORS, type GuideTheme } from "../layout/guideTheme";
import type { StanToken } from "./stanArt";

// Stan's colours and lettering, in one place. Colours are Fire's `StanPalette` (core/ui/stan): on the Dark ground Stan is cream with an
// ink screen and a cream bubble with ink letters; on Paper (the Light appearance) cream and ink trade places, orange stays and the grey (the teddy) darkens so it still reads.

export const STAN_COLORS: Readonly<
  Record<GuideTheme, Readonly<Record<StanToken, string>>>
> = {
  dark: {
    cream: "#F3EEE3",
    ink: "#1C1B19",
    accent: "#E8642C",
    grey: "#CFCBC2",
  },
  light: {
    cream: "#1C1B19",
    ink: "#F3EEE3",
    accent: "#E8642C",
    grey: "#5E5850",
  },
};

/** The lettering of Stan's bubble and of the "?" over his head: Ranchers (Fire `BroadcastType.Voice`), which app/assets/fonts carries. */
export const STAN_VOICE = {
  fontFamily: "Ranchers-Regular",
  /** The bubble's size, in the screens' own pixels (Fire's 22 sp). */
  bubbleFontSize: 30,
} as const;

/** The grey of a station screen's detail line on the Dark ground (Fire `BrandColors.Grey`, `StanPalette.Dark.grey`). */
export const STAN_DETAIL_GREY = STAN_COLORS.dark.grey;

/** The faces of a station screen (Fire `BroadcastType.Voice` and `.Mono`): Ranchers for the headline, Space Mono Bold for the status and detail. */
export const STAN_FONTS = {
  voice: "Ranchers-Regular",
  teletype: "SpaceMono-Bold",
} as const;

/** A line of text is placed by its baseline: its top is the baseline less this much of its size (the font's ascent, about). */
export const FONT_ASCENT = 0.8;

/** The face of a station screen's status and detail lines, and the opening's tagline: Space Mono Bold, `spacingEm` ems between letters. */
export const teletype = (size: number, spacingEm: number, color: string) => ({
  color,
  fontFamily: STAN_FONTS.teletype,
  fontSize: size,
  lineHeight: size,
  letterSpacing: size * spacingEm,
});

/** The shadow under Stan's feet on the Dark ground (Fire `StanPalette.Dark`: black at 40%). */
export const STAN_SHADOW = { color: "#000000", alpha: 0.4 } as const;

/**
 * Stan's stage ground, always Dark: the screen lift in the middle falling off to the edge, and the cream (as RGB) of the halftone dots on it.
 */
export const STAN_GROUND = {
  ...GUIDE_COLORS.dark.screenLift,
  dots: [0xf3, 0xee, 0xe3],
} as const;
