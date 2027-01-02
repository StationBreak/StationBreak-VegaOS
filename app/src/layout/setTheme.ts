// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The tokens of Fire's redesign, "The set" (stationbreaktv cf592f27: core/ui SetColors.kt, SetFocus.kt and
// docs/design/the-set-r8/SPEC.md 2.1 to 2.5), beside guideTheme.ts until the screens move over one at a time, so no screen mixes the set's amber focus with the old
// orange one. Lengths are Fire's dp: a screen scales them with designScale.ts. The safe area is screenFit.ts's OVERSCAN.
import { withAlpha, type GuideTheme } from "./guideTheme";

export interface SetColors {
  readonly chassis: string;
  readonly panel: string;
  readonly panelRaised: string;
  readonly seam: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  /** Episode codes in guide cells and later start times. */
  readonly textMuted72: string;
  /** For focus only; at most one amber focus a screen. */
  readonly focusAmber: string;
  readonly focusFill: string;
  readonly onAmber: string;
  readonly coralPilot: string;
  /** A slate's status line, lighter so that it is not taken for focus. */
  readonly statusAmber: string;
  readonly jade: string;
  readonly jadeProgress: string;
  readonly jadeHighlight: string;
  readonly logoBay: string;
  readonly tubeGlass: string;
  /** Setup screens are night only, so the two field colours are the same in light. */
  readonly fieldFill: string;
  readonly fieldBorder: string;
  /** The settings panel's vertical gradient, top and bottom (SPEC 3.8). */
  readonly sheetTop: string;
  readonly sheetBottom: string;
}

const MUTED_ALPHA = 0.72;

/** Fire's `SetColors.Night` (dark) and `SetColors.Day` (light), by the viewer's Appearance. */
export const SET_COLORS: Readonly<Record<GuideTheme, SetColors>> = {
  dark: {
    chassis: "#091411",
    panel: "#10221D",
    panelRaised: "#152D27",
    seam: "#21463C",
    textPrimary: "#F4EFE4",
    textSecondary: "#C8D5CF",
    textMuted72: withAlpha("#F4EFE4", MUTED_ALPHA),
    focusAmber: "#FFB838",
    focusFill: withAlpha("#FFB838", 0.18),
    onAmber: "#160D02",
    coralPilot: "#E8642C",
    statusAmber: "#FFB86A",
    jade: "#1D9B7B",
    jadeProgress: "#2BB592",
    jadeHighlight: "#8DF3D8",
    logoBay: "#07100E",
    tubeGlass: "#040A08",
    fieldFill: "#07100E",
    fieldBorder: "#2E6A58",
    sheetTop: "#122621",
    sheetBottom: "#0D1D19",
  },
  light: {
    chassis: "#D6E5DE",
    panel: "#EBF4F0",
    panelRaised: "#F4FAF7",
    seam: "#B2CEC3",
    textPrimary: "#0E1F1B",
    textSecondary: "#234038",
    textMuted72: withAlpha("#0E1F1B", MUTED_ALPHA),
    focusAmber: "#B86A00",
    focusFill: withAlpha("#B86A00", 0.16),
    onAmber: "#FFFFFF",
    coralPilot: "#D44D1A",
    statusAmber: "#FFB86A",
    jade: "#1D9B7B",
    jadeProgress: "#17876B",
    jadeHighlight: "#17876B",
    logoBay: "#0E1D19",
    tubeGlass: "#040A08",
    fieldFill: "#07100E",
    fieldBorder: "#2E6A58",
    sheetTop: "#F4FAF7",
    sheetBottom: "#EBF4F0",
  },
};

/** The jadeite rim gradient (key caps, time bar, settings header, dial rim, live chrome), the same in both appearances. */
export const JADE_RIM = {
  /** CSS degrees. */
  angle: 132,
  stops: [
    { offset: 0, color: "#8DF3D8" },
    { offset: 0.18, color: "#2BB592" },
    { offset: 0.54, color: "#17876B" },
    { offset: 0.88, color: "#0C5040" },
    { offset: 1, color: "#073128" },
  ],
} as const;

/** The ground of Fire's `WASH` over a setup screen's backdrop (SPEC 3.9), the same in both appearances; its alphas are SetupSlate's. */
export const SET_WASH = "#060E0C";

/** The dimmed guide behind the settings panel (Fire `SetSheet.SCRIM_ALPHA`), the same in both appearances. */
export const SET_SCRIM = withAlpha("#000000", 0.8);

/** The jade plate under a settings page's title (Fire SetSheet.kt `PlateStart`, `PlateMid`, `PlateEnd`), dark in both appearances. */
export const SET_PLATE = [
  { offset: 0, color: "#0E5443" },
  { offset: 0.5, color: "#0A3D30" },
  { offset: 1, color: "#072C22" },
] as const;

/** A settings row at rest (Fire `SetRow.RESTING_FILL_ALPHA`): white at 2.5%, in both appearances. */
export const SET_ROW_RESTING_FILL = withAlpha("#FFFFFF", 0.025);

/** Fire's `SetFocus`: no scale; the outline is drawn inside the element's bounds. */
export const SET_FOCUS = {
  outlineWidth: 2,
  /** The ring around the outline, in `focusAmber` at the appearance's alpha. */
  glowWidth: 0.5,
  glowAlpha: { dark: 0.28, light: 0.24 },
  /** The lamp bar at the left inside a focused guide cell, and its taller forms. */
  lampWidth: 3,
  lampHeight: 20,
  lampRadius: 1.5,
  settingsLampHeight: 23,
  pickerLampHeight: 22,
  /** Setup screens' buttons: the focused fill's alpha and lamp bar, and the resting border of buttons and fields. */
  buttonFillAlpha: 0.2,
  buttonLampWidth: 3.5,
  restingBorderWidth: 1,
  /** Weights (setType.ts): held in guide cells, stepped on settings rows. */
  guideCellWeight: "700",
  settingsRowWeight: "600",
  settingsRowFocusedWeight: "800",
} as const;

/** Corner radii (SPEC 2.3). A button is a pill: half its height. */
export const SET_RADIUS = {
  panel: 13,
  cell: 7,
  logoBay: 6,
  timeBar: 6,
  keyCap: 4.5,
  button: 18,
  field: 8,
  banner: 11,
} as const;

/** Spacing (SPEC 2.4). Panels and tubes may run to the bleed margin; text and focus stay in the safe area. */
export const SET_SPACING = {
  bleedSide: 40,
  bleedTopBottom: 23,
  infoToPictureGap: 22,
  upperToDeckGap: 11,
  infoPadding: { vertical: 9, horizontal: 14 },
  deckPadding: { vertical: 8, horizontal: 12 },
} as const;
