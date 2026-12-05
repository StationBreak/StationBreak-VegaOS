import type { Insets } from "./screenFit";

/**
 * The left panel of the settings sheet and the sign-out question: it runs to the screen's edge, what is on it keeps to the safe area
 * (screen fit), and its inner width stays what it was (592 design px of content and the 48 on its right), so only the margin moves.
 */
export function leftPanelStyle(s: (px: number) => number, insets: Insets) {
  return {
    width: s(592) + insets.left,
    paddingLeft: insets.left,
    paddingTop: insets.top,
    paddingBottom: insets.bottom,
    paddingRight: s(48),
  } as const;
}
