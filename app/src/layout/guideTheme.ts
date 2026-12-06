// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KeyValueStore } from "../storage/deviceStore";

// The Appearance choice and its palette (the Fire app's `GuideTheme` and `GuideColors`, core/ui GuideColors.kt and BrandColors.kt at
// 94c4c413). Dark is the default and is the brand's warm-ink palette; Light is its paper mode. The choice is the app's own and is never taken
// from the TV's system theme. Only the roles the screens drawn so far read are here; the guide's come with their own change.

export type GuideTheme = "dark" | "light";

/** The words for each theme (Fire `guide_theme_dark`, `guide_theme_light`). */
export const GUIDE_THEME_LABELS: Readonly<Record<GuideTheme, string>> = {
  dark: "Dark",
  light: "Light",
};

/** Dark unless the stored value is exactly "light": a missing or unknown value is the default (Fire `GuideTheme.decode`). */
export function decodeTheme(stored: string | null): GuideTheme {
  return stored === "light" ? "light" : "dark";
}

/** What a choice row's Select does: the next theme, round again (Fire `Change.Cycle`). */
export function nextTheme(theme: GuideTheme): GuideTheme {
  return theme === "dark" ? "light" : "dark";
}

export interface GuideColors {
  /** The page behind a screen. */
  readonly page: string;
  /** A card or a row on the page. */
  readonly card: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  /** A section flag's text on a sheet. */
  readonly sectionFlag: string;
  /** The focus ring and the accent. */
  readonly focusFill: string;
  /** A sheet drawn over a screen. */
  readonly sheet: string;
  /** A number or a debug line that should stand out (Fire's rating-badge colour: pale gold on Dark, dark amber on Light). */
  readonly highlight: string;
  /** DRAFT: Fire's error colour is not in the palette file; Dark keeps the colour the screens had, Light is a darker red for the paper. */
  readonly error: string;
}

/** Fire's `BrandColors` (Ink, Panel, Cream, Muted, Grey, Orange; Paper, PaperEdge, DarkGrey, DeepOrange, PaperLift) in the two themes. */
export const GUIDE_COLORS: Readonly<Record<GuideTheme, GuideColors>> = {
  dark: {
    page: "#1C1B19",
    card: "#262320",
    textPrimary: "#F3EEE3",
    textSecondary: "#B3AB9D",
    sectionFlag: "#CFCBC2",
    focusFill: "#E8642C",
    sheet: "#262320",
    highlight: "#FFD166",
    error: "#FF8080",
  },
  light: {
    page: "#F5F1E7",
    card: "#E6DFD0",
    textPrimary: "#1C1B19",
    textSecondary: "#5E5850",
    sectionFlag: "#5E5850",
    focusFill: "#AE400C",
    sheet: "#FBF8F1",
    highlight: "#7A4B00",
    error: "#B3261E",
  },
};

/** The key the choice is kept under (plain, no secret; pinned in `noCustomChannels.test.ts`). */
export const GUIDE_THEME_KEY = "stationbreak.guidetheme.v1";

/** The viewer's theme, kept in the plain key-value store (a preference, no secret, never tied to a session). */
export class GuideThemeSetting {
  constructor(private readonly kv: KeyValueStore) {}

  /** The stored theme; Dark when nothing is stored, it does not read back as Light, or the store fails. Never throws. */
  async load(): Promise<GuideTheme> {
    try {
      return decodeTheme(await this.kv.getItem(GUIDE_THEME_KEY));
    } catch {
      return "dark";
    }
  }

  /** Stores the theme; false when it could not be (the choice then applies to this run only). Never throws. */
  async save(theme: GuideTheme): Promise<boolean> {
    try {
      await this.kv.setItem(GUIDE_THEME_KEY, theme);
      return true;
    } catch {
      return false;
    }
  }
}
