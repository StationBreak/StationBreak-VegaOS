import type { GuideColors } from "./guideTheme";
import type { Insets } from "./screenFit";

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
    borderRightWidth: s(2),
    borderRightColor: colors.sheetEdge,
  } as const;
}
