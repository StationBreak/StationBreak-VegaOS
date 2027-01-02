// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { GUIDE_COLORS } from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";
import { SET_LOOK } from "./setLook";

describe.each(["dark", "light"] as const)("SET_LOOK %s", (theme) => {
  it("gives each role Fire's set colour and keeps the viewer's accents", () => {
    const set = SET_COLORS[theme];
    expect(SET_LOOK[theme]).toEqual({
      ...GUIDE_COLORS[theme],
      page: set.chassis,
      card: set.panel,
      sheet: set.sheetTop,
      textPrimary: set.textPrimary,
      textSecondary: set.textSecondary,
      line: set.seam,
      keyCapStroke: set.seam,
      nowLine: set.coralPilot,
      focusFill: set.focusAmber,
    });
  });
});
