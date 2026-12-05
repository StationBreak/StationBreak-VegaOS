import { leftPanelStyle } from "./fitLayout";
import { safeInsets } from "./screenFit";
import { scaleFor } from "./designScale";

describe("the left panel of the sheet and the question", () => {
  it("keeps its content to the safe area on the left, top and bottom, and its inner width (592 + 48 design px) whatever the fit", () => {
    const s = scaleFor(1920);
    for (const fit of ["safe", "edge"] as const) {
      const insets = safeInsets(1920, 1080, fit);
      const style = leftPanelStyle(s, insets);
      expect(style.paddingLeft).toBe(insets.left);
      expect(style.paddingTop).toBe(insets.top);
      expect(style.paddingBottom).toBe(insets.bottom);
      expect(style.paddingRight).toBe(48);
      expect(style.width - style.paddingLeft - style.paddingRight).toBe(
        592 - 48,
      );
    }
  });
});
