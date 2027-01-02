import { GUIDE_COLORS, withAlpha } from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";
import { paletteFor } from "./guidePalette";

// The guide's colours, field by field: The set's ground, text and lines (Fire's `setLook`), the viewer palette's focus.

describe("the guide's palette", () => {
  it("Dark: the warm ink, field by field", () => {
    expect(paletteFor(GUIDE_COLORS.dark)).toEqual({
      scrim: "rgba(9, 20, 17, 0.82)",
      panel: "rgba(16, 34, 29, 0.9)",
      cell: "#10221D",
      // The break cell: the card at 50% (SLATE_ALPHA).
      focus: "#E8642C",
      focusText: "#1C1B19",
      focusDim: "rgba(28, 27, 25, 0.9)",
      // Fire: ring = focusFill (GuideColors), so the focus shows no outline of another colour.
      ring: "#E8642C",
      noRing: "transparent",
      text: "#F4EFE4",
      dim: "#C8D5CF",
      // The rail through the grid: the now line at Fire's rail alpha (35%).
      now: "rgba(232, 100, 44, 0.35)",
      line: "#21463C",
      progressTrack: "#21463C",
      focusTrack: "rgba(28, 27, 25, 0.2)",
    });
  });

  it("Light: the paper, field by field", () => {
    expect(paletteFor(GUIDE_COLORS.light)).toEqual({
      scrim: "rgba(214, 229, 222, 0.82)",
      panel: "rgba(235, 244, 240, 0.9)",
      cell: "#EBF4F0",
      focus: "#AE400C",
      focusText: "#F3EEE3",
      focusDim: "rgba(243, 238, 227, 0.95)",
      ring: "#AE400C",
      noRing: "transparent",
      text: "#0E1F1B",
      dim: "#234038",
      // 60% on the paper, where 35% is lost.
      now: "rgba(212, 77, 26, 0.6)",
      line: "#B2CEC3",
      progressTrack: "#B2CEC3",
      focusTrack: "rgba(243, 238, 227, 0.2)",
    });
  });

  it("is ONE object per palette: the same one every time it is asked for, so every cell and every style sheet shares it", () => {
    expect(paletteFor(GUIDE_COLORS.dark)).toBe(paletteFor(GUIDE_COLORS.dark));
    expect(paletteFor(GUIDE_COLORS.light)).toBe(paletteFor(GUIDE_COLORS.light));
    expect(paletteFor(GUIDE_COLORS.dark)).not.toBe(
      paletteFor(GUIDE_COLORS.light),
    );
  });

  it("the now line is the set's coral, as a rail at 35% on Dark and 60% on Light", () => {
    expect(GUIDE_COLORS.dark.nowRailAlpha).toBe(0.35);
    expect(GUIDE_COLORS.light.nowRailAlpha).toBe(0.6);
    expect(withAlpha(SET_COLORS.dark.coralPilot, 0.35)).toBe(
      paletteFor(GUIDE_COLORS.dark).now,
    );
  });

  describe("contrast over any picture (WCAG 2.x)", () => {
    const channel = (v: number) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const rgbOf = (colour: string): [number, number, number] => {
      if (colour.startsWith("#")) {
        return [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)) as [
          number,
          number,
          number,
        ];
      }
      return colour
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number) as [number, number, number];
    };
    const luminance = ([r, g, b]: [number, number, number]) =>
      0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    const ratio = (
      a: [number, number, number],
      b: [number, number, number],
    ) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    /** `layer` (an rgba or a #RRGGBB) laid over the opaque `under`. */
    const over = (
      layer: string,
      under: [number, number, number],
    ): [number, number, number] => {
      const alpha = layer.startsWith("rgba")
        ? Number(layer.match(/[\d.]+/g)![3])
        : 1;
      const rgb = rgbOf(layer);
      return rgb.map((v, i) => v * alpha + under[i] * (1 - alpha)) as [
        number,
        number,
        number,
      ];
    };
    const BLACK: [number, number, number] = [0, 0, 0];
    const WHITE: [number, number, number] = [255, 255, 255];

    // The guide's text is large: at least 28 px on the 1920-wide design (the smallest, the count line and the secondary lines, is 28). WCAG
    // asks 3:1 for large text and 4.5:1 below 24 px.
    it("the primary and the secondary text hold 3:1 on the grid's ground and on the panel over a pure black and a pure white picture, in both themes", () => {
      for (const theme of ["dark", "light"] as const) {
        const palette = paletteFor(GUIDE_COLORS[theme]);
        for (const picture of [BLACK, WHITE]) {
          for (const ground of [palette.scrim, palette.panel]) {
            const under = over(ground, picture);
            for (const text of [palette.text, palette.dim]) {
              expect(ratio(rgbOf(text), under)).toBeGreaterThanOrEqual(3);
            }
          }
        }
      }
    });

    it("the text on the focus fill holds 4.5:1, and the cells' text holds 4.5:1 on the cell", () => {
      for (const theme of ["dark", "light"] as const) {
        const palette = paletteFor(GUIDE_COLORS[theme]);
        expect(
          ratio(rgbOf(palette.focusText), rgbOf(palette.focus)),
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          ratio(rgbOf(palette.text), rgbOf(palette.cell)),
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          ratio(rgbOf(palette.dim), rgbOf(palette.cell)),
        ).toBeGreaterThanOrEqual(4.5);
      }
    });

    it("the ring round the focus is the focus fill itself, as on Fire, and the fill holds 3:1 against the ground", () => {
      for (const theme of ["dark", "light"] as const) {
        const palette = paletteFor(GUIDE_COLORS[theme]);
        expect(palette.ring).toBe(palette.focus);
        expect(
          ratio(rgbOf(palette.focus), rgbOf(SET_COLORS[theme].chassis)),
        ).toBeGreaterThanOrEqual(3);
      }
    });
  });
});
