import { GUIDE_COLORS } from "../layout/guideTheme";
import { paletteFor } from "./channelsPalette";

// The Channels screen's colours, field by field, from Fire's GuideColors roles (core/ui GuideColors.kt at 94c4c413).

describe("the Channels screen's palette", () => {
  it("Dark: the warm ink, field by field", () => {
    expect(paletteFor(GUIDE_COLORS.dark)).toEqual({
      scrim: "#1C1B19",
      panel: "#262320",
      row: "#262320",
      ring: "#E8642C",
      noRing: "transparent",
      text: "#F3EEE3",
      dim: "#B3AB9D",
      line: "#3D3832",
      band: {
        tots: "#6FCF97",
        kids: "#5AB0E8",
        teens: "#A98BE8",
        adults: "#B3AB9D",
      },
    });
  });

  it("Light: the paper, field by field", () => {
    expect(paletteFor(GUIDE_COLORS.light)).toEqual({
      scrim: "#F5F1E7",
      panel: "#FBF8F1",
      row: "#E6DFD0",
      ring: "#AE400C",
      noRing: "transparent",
      text: "#1C1B19",
      dim: "#5E5850",
      line: "rgba(28, 27, 25, 0.2)",
      band: {
        tots: "#2E8B57",
        kids: "#1F6FB5",
        teens: "#6B4FB8",
        adults: "#5E5850",
      },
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
