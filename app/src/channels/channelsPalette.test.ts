import { GUIDE_COLORS } from "../layout/guideTheme";
import { paletteFor } from "./channelsPalette";

// The Channels screen's colours, field by field, from Fire's GuideColors roles (core/ui GuideColors.kt at 94c4c413).

describe("the Channels screen's palette", () => {
  it("Dark: the warm ink, field by field", () => {
    expect(paletteFor(GUIDE_COLORS.dark)).toEqual({
      scrim: "#1C1B19",
      panel: "#262320",
      row: "#262320",
      focus: "#E8642C",
      ring: "#F3EEE3",
      noRing: "transparent",
      text: "#F3EEE3",
      dim: "#B3AB9D",
      onFocus: "#1C1B19",
    });
  });

  it("Light: the paper, field by field", () => {
    expect(paletteFor(GUIDE_COLORS.light)).toEqual({
      scrim: "#F5F1E7",
      panel: "#FBF8F1",
      row: "#E6DFD0",
      focus: "#AE400C",
      ring: "#1C1B19",
      noRing: "transparent",
      text: "#1C1B19",
      dim: "#5E5850",
      onFocus: "#F3EEE3",
    });
  });

  it("is ONE object per palette, the same one every time it is asked for (every row shares it), and a theme switch gives a different, correctly valued one", () => {
    const dark = paletteFor(GUIDE_COLORS.dark);
    const light = paletteFor(GUIDE_COLORS.light);
    expect(paletteFor(GUIDE_COLORS.dark)).toBe(dark);
    expect(paletteFor(GUIDE_COLORS.light)).toBe(light);
    expect(light).not.toBe(dark);
    expect(light.scrim).toBe(GUIDE_COLORS.light.page);
    expect(dark.scrim).toBe(GUIDE_COLORS.dark.page);
  });
});
