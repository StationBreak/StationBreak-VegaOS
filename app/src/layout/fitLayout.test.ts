import { leftPanelStyle } from "./fitLayout";
import { safeInsets } from "./screenFit";
import { scaleFor } from "./designScale";

describe("the left panel of the sheet and the question", () => {
  it("keeps its content to the safe area on the left, top and bottom, and its inner width (Fire's 380 dp sheet less its 16 dp padding) whatever the fit", () => {
    const s = scaleFor(1920);
    for (const fit of ["safe", "edge"] as const) {
      const insets = safeInsets(1920, 1080, fit);
      const style = leftPanelStyle(s, insets);
      expect(style.paddingLeft).toBe(insets.left);
      expect(style.paddingTop).toBe(insets.top);
      expect(style.paddingBottom).toBe(insets.bottom);
      expect(style.paddingRight).toBe(32);
      // Fire `SheetMeasures.Width`: 380 dp from the safe area's edge.
      expect(style.width - insets.left).toBe(760);
      expect(style.width - style.paddingLeft - style.paddingRight).toBe(
        760 - 32,
      );
    }
  });
});
