// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The type of Fire's redesign, "The set" (stationbreaktv at cf592f27: core/ui SetType.kt
// and TypeScale.kt, and docs/design/the-set-r8/SPEC.md 2.2):
// Jost for titles and numbers, Plus Jakarta Sans for UI text, beside typography.ts until the screens move over. Both carry `tnum`.
// The files are not in FontsGate's list: a screen that adopts the set registers SET_FONT_FILES then.
import type { TextStyle } from "react-native";
import { dpFor } from "./designScale";

export const SET_FONT_FILES = {
  "Jost-Regular": require("../../assets/fonts/Jost-Regular.ttf"),
  "Jost-Medium": require("../../assets/fonts/Jost-Medium.ttf"),
  "Jost-SemiBold": require("../../assets/fonts/Jost-SemiBold.ttf"),
  "Jost-Bold": require("../../assets/fonts/Jost-Bold.ttf"),
  "Jost-ExtraBold": require("../../assets/fonts/Jost-ExtraBold.ttf"),
  "PlusJakartaSans-Regular": require("../../assets/fonts/PlusJakartaSans-Regular.ttf"),
  "PlusJakartaSans-Medium": require("../../assets/fonts/PlusJakartaSans-Medium.ttf"),
  "PlusJakartaSans-SemiBold": require("../../assets/fonts/PlusJakartaSans-SemiBold.ttf"),
  "PlusJakartaSans-Bold": require("../../assets/fonts/PlusJakartaSans-Bold.ttf"),
  "PlusJakartaSans-ExtraBold": require("../../assets/fonts/PlusJakartaSans-ExtraBold.ttf"),
} as const;

export type SetFontFamily = keyof typeof SET_FONT_FILES;
export type SetFace = "Jost" | "PlusJakartaSans";
export type SetWeight = "400" | "500" | "600" | "700" | "800";

const WEIGHT_NAMES = {
  "400": "Regular",
  "500": "Medium",
  "600": "SemiBold",
  "700": "Bold",
  "800": "ExtraBold",
} as const;

/** The file of a face at a weight: the weight is the family, as in typography.ts. */
export function setFontFor(face: SetFace, weight: SetWeight): SetFontFamily {
  return `${face}-${WEIGHT_NAMES[weight]}`;
}

/** Fire's `SetType.TABULAR`, for clocks, dial numbers, times, scores and countdowns. */
export const SET_TABULAR: TextStyle = { fontVariant: ["tabular-nums"] };

/** Fire's `TypeScale` for the set, in Fire's sp: labels of three words or fewer, a sub-line under a row, sentences. */
export const SET_TYPE_SCALE = { floor: 12, subLine: 13, min: 14 } as const;

/** The roles of SPEC 2.2 that have one size. Sizes are Fire's sp. */
const SET_ROLES = {
  infoTitle: { face: "Jost", weight: "700", size: 24 },
  settingsTitle: { face: "Jost", weight: "700", size: 22 },
  livePrimary: { face: "PlusJakartaSans", weight: "600", size: 16 },
  sentence: {
    face: "PlusJakartaSans",
    weight: "500",
    size: SET_TYPE_SCALE.min,
  },
  subLine: {
    face: "PlusJakartaSans",
    weight: "500",
    size: SET_TYPE_SCALE.subLine,
  },
  label: {
    face: "PlusJakartaSans",
    weight: "500",
    size: SET_TYPE_SCALE.floor,
  },
} as const;

export type SetRole = keyof typeof SET_ROLES;

/** The family and size of a role at a window `width` wide. A screen may set another of the role's weights with setFontFor. */
export function setRole(
  role: SetRole,
  width: number,
): Pick<TextStyle, "fontFamily" | "fontSize"> {
  const { face, weight, size } = SET_ROLES[role];
  return { fontFamily: setFontFor(face, weight), fontSize: dpFor(width)(size) };
}
