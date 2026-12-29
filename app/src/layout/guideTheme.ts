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
  /**
   * The soft radial lift of a setup screen's ground and Stan's stage: `lift` in the middle, `edge` outward (Fire `StanPalette` `groundLift` and
   * `groundEdge`, drawn by `screenLift`). Fire's setup is always Dark; Light takes its Paper ground.
   */
  readonly screenLift: Readonly<Record<"lift" | "edge", string>>;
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
  /** The 1 dp line on a sheet's edge (Fire `sheet.line`: the line colour on Dark, ink at 20% on Light). */
  readonly sheetEdge: string;
  /** Text on the focus fill (Fire `focusText`: ink on Dark's orange, cream on Light's deep orange). */
  readonly focusText: string;
  /** How much of `focusText` a second line on the focus fill shows (Fire `focusTextSecondary`: 90%, 95% on Light). */
  readonly focusSecondaryAlpha: number;
  /** The 1 dp rules and the outline of an unfocused cell (Fire `line`). */
  readonly line: string;
  /** The now line through the grid (Fire `nowLine`: the accent, the same colour as the focus fill in both themes). */
  readonly nowLine: string;
  /** How much of `nowLine` the rail through the grid shows (Fire `nowRailAlpha`: 35%, 60% on Light where 35% is lost on the paper). */
  readonly nowRailAlpha: number;
  /** The unfilled part of a cell's progress line (Fire `progressTrack`; the filled part is the accent). */
  readonly progressTrack: string;
  /**
   * The ink the channel marks are tinted with: their mono render drawn in this colour (Light), or null to draw the colour render as it is
   * (Dark) (Fire `markTint`).
   */
  readonly markTint: string | null;
  /** A number or a debug line that should stand out (Fire's rating-badge colour: pale gold on Dark, dark amber on Light). */
  readonly highlight: string;
  /** A hint's key cap outline (Fire `PanelColors.keyCapStroke`: Grey in Dark, PaperLine in Light). */
  readonly keyCapStroke: string;
  /** Dark is tv-material's dark error (Fire's `colorScheme.error`, Error80); Light is a darker red, since that one is lost on the paper (Fire's setup is always Dark). */
  readonly error: string;
  /** The number bands' accents, for a stripe on a row (Fire `BandColors`: Tots green, Kids blue, Teens violet, Adults the muted grey, which has no row stripe). Shapes, never text. */
  readonly band: Readonly<Record<"tots" | "kids" | "teens" | "adults", string>>;
}

/** Fire's `BrandColors` (Ink, Panel, Cream, Muted, Grey, Orange; Paper, PaperEdge, DarkGrey, DeepOrange, PaperLift) in the two themes. */
export const GUIDE_COLORS: Readonly<Record<GuideTheme, GuideColors>> = {
  dark: {
    page: "#1C1B19",
    screenLift: { lift: "#2E2A25", edge: "#151412" },
    card: "#262320",
    textPrimary: "#F3EEE3",
    textSecondary: "#B3AB9D",
    sectionFlag: "#CFCBC2",
    focusFill: "#E8642C",
    sheet: "#262320",
    sheetEdge: "#3D3832",
    focusText: "#1C1B19",
    focusSecondaryAlpha: 0.9,
    line: "#3D3832",
    nowLine: "#E8642C",
    nowRailAlpha: 0.35,
    progressTrack: "#3D3832",
    markTint: null,
    highlight: "#FFD166",
    keyCapStroke: "#CFCBC2",
    error: "#F2B8B5",
    band: {
      tots: "#6FCF97",
      kids: "#5AB0E8",
      teens: "#A98BE8",
      adults: "#B3AB9D",
    },
  },
  light: {
    page: "#F5F1E7",
    screenLift: { lift: "#F5F1E7", edge: "#E6DFD0" },
    card: "#E6DFD0",
    textPrimary: "#1C1B19",
    textSecondary: "#5E5850",
    sectionFlag: "#5E5850",
    focusFill: "#AE400C",
    sheet: "#FBF8F1",
    sheetEdge: "rgba(28, 27, 25, 0.2)",
    focusText: "#F3EEE3",
    focusSecondaryAlpha: 0.95,
    line: "#D2CFC6",
    nowLine: "#AE400C",
    nowRailAlpha: 0.6,
    progressTrack: "#D7D3CA",
    markTint: "#1C1B19",
    highlight: "#7A4B00",
    keyCapStroke: "#D2CFC6",
    error: "#B3261E",
    band: {
      tots: "#2E8B57",
      kids: "#1F6FB5",
      teens: "#6B4FB8",
      adults: "#5E5850",
    },
  },
};

/** `hex` (`#RRGGBB`) as an `rgba(...)` colour at `alpha`: a scrim or a panel over the picture takes the palette's colour, translucent. */
export function withAlpha(hex: string, alpha: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) {
    throw new RangeError("withAlpha takes a #RRGGBB colour");
  }
  const clamped = Math.min(1, Math.max(0, alpha));
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${clamped})`;
}

/** The key the choice is kept under (plain, no secret; pinned in `storagePins.test.ts`). */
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

/** Fire `INERT_ALPHA`: a row Family Mode has switched off is drawn dimmer. */
export const INERT_ALPHA = 0.55;

/** The scrim under a sheet over the guide: black at 55% (Fire `SHEET_SCRIM_ALPHA`), which dims either theme. */
export const SHEET_SCRIM = "rgba(0, 0, 0, 0.55)";

/** The dim behind a dialog: black at 60%, Android's `backgroundDimAmount` in the `DeviceDefault` dialog theme Fire's `Dialog` takes. */
export const DIALOG_SCRIM = "rgba(0, 0, 0, 0.6)";

/**
 * The plate a logo sits on in the Light theme (Fire `LogoPlate`): the Dark page at 92%, in both themes, since a logo is drawn for a dark ground and
 * is often light.
 */
export const LOGO_PLATE = withAlpha(GUIDE_COLORS.dark.page, 0.92);
