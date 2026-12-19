// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { GuideTheme } from "../layout/guideTheme";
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

/** The shadow under Stan's feet on the Dark ground (Fire `StanPalette.Dark`: black at 40%). */
export const STAN_SHADOW = { color: "#000000", alpha: 0.4 } as const;
