import type { GuideColors } from "./guideTheme";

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
