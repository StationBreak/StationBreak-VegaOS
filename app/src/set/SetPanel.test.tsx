// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { safeInsets } from "../layout/screenFit";
import { pictureRect } from "../layout/pictureRect";
import { SET_COLORS } from "../layout/setTheme";
import { setPanelStyle } from "./SetPanel";

describe("the set's settings panel", () => {
  it("is Fire's 446 dp from the safe area's edge at either fit, keeps its content to the safe area, and stops short of the picture", () => {
    for (const fit of ["safe", "edge"] as const) {
      const insets = safeInsets(1920, 1080, fit);
      const style = setPanelStyle(1920, insets, SET_COLORS.dark);
      expect(style.width - insets.left).toBe(892);
      expect(style.paddingLeft).toBe(insets.left);
      expect(style.paddingTop).toBe(insets.top);
      expect(style.paddingBottom).toBe(insets.bottom);
      expect(style.paddingRight).toBe(32);
      expect(style.width).toBeLessThanOrEqual(pictureRect(1920, insets).left);
    }
  });

  it("draws the seam in the appearance's colour", () => {
    const insets = safeInsets(1920, 1080, "safe");
    for (const theme of ["dark", "light"] as const) {
      const style = setPanelStyle(1920, insets, SET_COLORS[theme]);
      expect(style.borderRightWidth).toBe(2);
      expect(style.borderRightColor).toBe(SET_COLORS[theme].seam);
    }
  });
});
