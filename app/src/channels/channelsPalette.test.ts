import { GUIDE_COLORS } from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";
import { contrastRatio } from "../layout/testing";
import { paletteFor } from "./channelsPalette";

// The Channels screen's colours, field by field, from The set (Fire's `ChannelsPalette`), with the viewer palette's band accents.

describe("the Channels screen's palette", () => {
  it("Dark: the night set, field by field", () => {
    expect(paletteFor(GUIDE_COLORS.dark)).toEqual({
      scrim: "#091411",
      ring: "#FFB838",
      rest: "rgba(244, 239, 228, 0.025)",
      fill: SET_COLORS.dark.focusFill,
      text: "#F4EFE4",
      dim: "#C8D5CF",
      line: "#21463C",
      band: {
        tots: "#6FCF97",
        kids: "#5AB0E8",
        teens: "#A98BE8",
        adults: "#B3AB9D",
      },
    });
  });

  it("Light: the day set, field by field", () => {
    expect(paletteFor(GUIDE_COLORS.light)).toEqual({
      scrim: "#D6E5DE",
      ring: "#B86A00",
      rest: "rgba(14, 31, 27, 0.025)",
      fill: SET_COLORS.light.focusFill,
      text: "#0E1F1B",
      dim: "#234038",
      line: "#B2CEC3",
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
    expect(light.scrim).toBe(SET_COLORS.light.chassis);
    expect(dark.scrim).toBe(SET_COLORS.dark.chassis);
  });

  // Fire's `ChannelsPaletteTest`: the text holds 4.5:1 on the ground and the focus ring 3:1.
  it.each(["dark", "light"] as const)("%s holds its contrast", (theme) => {
    const p = paletteFor(GUIDE_COLORS[theme]);
    expect(contrastRatio(p.text, p.scrim)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.dim, p.scrim)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(p.ring, p.scrim)).toBeGreaterThanOrEqual(3);
  });
});
