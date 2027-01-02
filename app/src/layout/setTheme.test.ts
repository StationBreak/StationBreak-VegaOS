import { JADE_RIM, SET_COLORS, SET_FOCUS } from "./setTheme";
import { contrastRatio } from "./testing";

// Fire's SetColorsTest (core/ui at cf592f27).

describe("the set's tokens", () => {
  const { dark, light } = SET_COLORS;

  it("has the spec's focus amber and fill in both appearances", () => {
    expect([dark.focusAmber, light.focusAmber]).toEqual(["#FFB838", "#B86A00"]);
    expect(dark.focusFill).toBe("rgba(255, 184, 56, 0.18)");
    expect(light.focusFill).toBe("rgba(184, 106, 0, 0.16)");
  });

  it("has a 2 dp focus outline", () => {
    expect(SET_FOCUS.outlineWidth).toBe(2);
  });

  it("keeps focus and text readable on the panel", () => {
    for (const c of [dark, light]) {
      expect(contrastRatio(c.focusAmber, c.panel)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(c.focusAmber, c.chassis)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(c.textPrimary, c.panel)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.textSecondary, c.panel)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrastRatio(c.jadeProgress, c.panel)).toBeGreaterThanOrEqual(3);
    }
    // The spec's light figures, against the light panel.
    expect(contrastRatio(light.focusAmber, light.panel)).toBeGreaterThanOrEqual(
      3.6,
    );
    expect(
      contrastRatio(light.jadeProgress, light.panel),
    ).toBeGreaterThanOrEqual(3.9);
  });

  it("mutes text to 72% of the primary colour", () => {
    expect(dark.textMuted72).toBe("rgba(244, 239, 228, 0.72)");
    expect(light.textMuted72).toBe("rgba(14, 31, 27, 0.72)");
  });

  it("has the five rim gradient stops", () => {
    expect(JADE_RIM.stops.map((s) => s.offset)).toEqual([
      0, 0.18, 0.54, 0.88, 1,
    ]);
    expect(JADE_RIM.stops[0].color).toBe("#8DF3D8");
    expect(JADE_RIM.stops[4].color).toBe("#073128");
  });
});
