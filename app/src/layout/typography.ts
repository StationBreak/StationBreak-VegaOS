// Fire's type (core/ui GuideType.kt, StationBreakTypography.kt): Manrope everywhere, tabular figures for times, the clock and
// channel numbers. Space Mono Bold and Ranchers are bundled and loaded too, for the teletype flags and the station bug, which
// Vega's screens do not have yet. React Native picks a font file by family name, not by weight, so each bundled file is its own
// family and a weight is a family choice. The files are in assets/fonts (see FONTS.md there); the family name is the file
// name, as @amazon-devices/expo-font asks.
import type { TextStyle } from "react-native";

export const FONT_FILES = {
  "Manrope-Regular": require("../../assets/fonts/Manrope-Regular.ttf"),
  "Manrope-Medium": require("../../assets/fonts/Manrope-Medium.ttf"),
  "Manrope-SemiBold": require("../../assets/fonts/Manrope-SemiBold.ttf"),
  "Manrope-Bold": require("../../assets/fonts/Manrope-Bold.ttf"),
  "SpaceMono-Bold": require("../../assets/fonts/SpaceMono-Bold.ttf"),
  "Ranchers-Regular": require("../../assets/fonts/Ranchers-Regular.ttf"),
} as const;

export type FontFamily = keyof typeof FONT_FILES;

/** The CSS-style weights the screens use. */
export type GuideWeight = "400" | "500" | "600" | "700" | "800" | "bold";

/** Manrope ships four static weights (as on Fire); 700 and up use Bold. */
export function manropeFor(weight: GuideWeight): FontFamily {
  switch (weight) {
    case "400":
      return "Manrope-Regular";
    case "500":
      return "Manrope-Medium";
    case "600":
      return "Manrope-SemiBold";
    default:
      return "Manrope-Bold";
  }
}

/** Fire's guideText: Manrope at [weight], proportional figures. The weight is the family, so no fontWeight is set. */
export function guideText(weight: GuideWeight = "400"): TextStyle {
  return { fontFamily: manropeFor(weight) };
}

/**
 * Fire's guideFigures: times, ranges, the clock and channel numbers. Tabular figures come from the OpenType `tnum`
 * feature of the Manrope files, which `fontVariant: ["tabular-nums"]` asks for (Fire: fontFeatureSettings "tnum").
 */
export function guideFigures(weight: GuideWeight = "400"): TextStyle {
  return { ...guideText(weight), fontVariant: ["tabular-nums"] };
}
