// Fire's type (core/ui GuideType.kt, StationBreakTypography.kt): Manrope everywhere, tabular figures for times, the clock and
// channel numbers. Space Mono Bold and Ranchers are bundled and loaded too, for the teletype flags and the station bug, which
// Vega's screens do not have yet. React Native picks a font file by family name, not by weight, so each bundled file is its own
// family and a weight is a family choice. The files are in assets/fonts (see FONTS.md there); the family name is the file
// name, as @amazon-devices/expo-font asks.
import type { TextStyle } from "react-native";
import { dpFor, dpUnit } from "./designScale";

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
 * Fire's guideProse, for text that can wrap: guideText at `size` (already scaled) with a 1.2x line height. The other
 * guideText lines keep their own metrics.
 */
export function guideProse(
  size: number,
  weight: GuideWeight = "400",
): TextStyle {
  return { ...guideText(weight), fontSize: size, lineHeight: size * 1.2 };
}

/**
 * Fire's guideFigures: times, ranges, the clock and channel numbers. Tabular figures come from the OpenType `tnum`
 * feature of the Manrope files, which `fontVariant: ["tabular-nums"]` asks for (Fire: fontFeatureSettings "tnum").
 */
export function guideFigures(weight: GuideWeight = "400"): TextStyle {
  return { ...guideText(weight), fontVariant: ["tabular-nums"] };
}

// Fire's setup type (StationBreakTypography.kt: headlineLarge 40 sp, `screenBody` 20 sp, `screenDetail` 18 sp). Fire's body styles are
// tv-material's bodyLarge with only the size changed, so they keep its 24 sp line height and 0.5 sp letter spacing; the headline is
// headlineLarge's 40 sp line height, no tracking, Regular weight. Fire's sp are drawn at its density of 2, so each is two design pixels
// (`scaleFor`'s 1920-wide design) and is scaled by the real window width, like the guide's.
const SETUP_TYPE_SP = {
  headline: { size: 40, lineHeight: 40, tracking: 0 },
  // headlineMedium (the cleartext dialog's title) and titleLarge (the welcome tagline), tv-material's.
  subhead: { size: 28, lineHeight: 36, tracking: 0 },
  tagline: { size: 22, lineHeight: 28, tracking: 0 },
  body: { size: 20, lineHeight: 24, tracking: 0.5 },
  detail: { size: 18, lineHeight: 24, tracking: 0.5 },
} as const;

export type SetupTypeSlot = keyof typeof SETUP_TYPE_SP;

/** The text style of a setup slot at a window `width` wide (size, line height and letter spacing; the weight is Regular, `Text`'s own). */
export function setupType(
  slot: SetupTypeSlot,
  width: number,
): Pick<TextStyle, "fontSize" | "lineHeight" | "letterSpacing"> {
  const sp = SETUP_TYPE_SP[slot];
  const dp = dpFor(width);
  return {
    fontSize: dp(sp.size),
    lineHeight: dp(sp.lineHeight),
    letterSpacing: sp.tracking * dpUnit(width),
  };
}
