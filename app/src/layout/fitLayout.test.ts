import { leftPanelStyle } from "./fitLayout";
import { GUIDE_COLORS } from "./guideTheme";
import { safeInsets } from "./screenFit";
import { scaleFor } from "./designScale";

describe("the left panel of the sheet and the question", () => {
  it("keeps its content to the safe area on the left, top and bottom, and its inner width (Fire's 380 dp sheet less its 16 dp padding) whatever the fit", () => {
    const s = scaleFor(1920);
    for (const fit of ["safe", "edge"] as const) {
      const insets = safeInsets(1920, 1080, fit);
      const style = leftPanelStyle(s, insets, GUIDE_COLORS.dark);
      expect(style.paddingLeft).toBe(insets.left);
      expect(style.paddingTop).toBe(insets.top);
      expect(style.paddingBottom).toBe(insets.bottom);
      expect(style.paddingRight).toBe(32);
      // Fire `SheetMeasures.Width`: 380 dp from the safe area's edge.
      expect(style.width - insets.left).toBe(760);
      // The 1 dp edge line sits inside the 380 dp, so the content is Fire's 363 dp.
      expect(
        style.width -
          style.paddingLeft -
          style.paddingRight -
          style.borderRightWidth,
      ).toBe(726);
    }
  });

  it("draws Fire's edge line: the line colour on Dark, ink at 20% on Light (Sheet.kt `sheet.line`)", () => {
    const line = (theme: "dark" | "light") =>
      leftPanelStyle(
        scaleFor(1920),
        safeInsets(1920, 1080, "safe"),
        GUIDE_COLORS[theme],
      );
    expect(line("dark").borderRightWidth).toBe(2);
    expect(line("dark").borderRightColor).toBe("#3D3832");
    expect(line("light").borderRightColor).toBe("rgba(28, 27, 25, 0.2)");
  });
});
