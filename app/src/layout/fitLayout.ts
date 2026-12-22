import type { GuideColors } from "./guideTheme";
import type { Insets } from "./screenFit";

/** Fire's 1 dp line on the side of a sheet that faces the screen (`Sheet.kt` `SheetLineWidth`, `sheet.line`). */
export function sheetEdgeLine<Side extends "Left" | "Right">(
  s: (px: number) => number,
  colors: GuideColors,
  side: Side,
) {
  return {
    [`border${side}Width`]: s(2),
    [`border${side}Color`]: colors.sheetEdge,
  } as Record<`border${Side}Width`, number> &
    Record<`border${Side}Color`, string>;
}

/**
 * The left panel of the settings sheet and the sign-out question: it runs to the screen's edge, what is on it keeps to the safe area
 * (screen fit), and its inner width is the same at either fit, so only the margin moves. Fire's `SheetMeasures`: 380 dp wide from the safe
 * area's edge, 16 dp of it padding on the right and 1 dp of it the line on that edge.
 */
export function leftPanelStyle(
  s: (px: number) => number,
  insets: Insets,
  colors: GuideColors,
) {
  return {
    width: s(760) + insets.left,
    paddingLeft: insets.left,
    paddingTop: insets.top,
    paddingBottom: insets.bottom,
    paddingRight: s(32),
    ...sheetEdgeLine(s, colors, "Right"),
  } as const;
}
