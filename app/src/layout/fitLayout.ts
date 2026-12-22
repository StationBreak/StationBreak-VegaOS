import type { Insets } from "./screenFit";

/**
 * The left panel of the settings sheet and the sign-out question: it runs to the screen's edge, what is on it keeps to the safe area
 * (screen fit), and its inner width is the same at either fit, so only the margin moves. Fire's `SheetMeasures`: 380 dp wide from the safe
 * area's edge, 16 dp of it padding on the right.
 */
export function leftPanelStyle(s: (px: number) => number, insets: Insets) {
  return {
    width: s(760) + insets.left,
    paddingLeft: insets.left,
    paddingTop: insets.top,
    paddingBottom: insets.bottom,
    paddingRight: s(32),
  } as const;
}
