import { dpFor, dpUnit } from "./designScale";
import { setupType } from "./typography";
import { GUIDE_COLORS } from "./guideTheme";

// Fire v1.0.0 StationBreakTypography.kt: headlineLarge 40 sp, screenBody 20 sp, screenDetail 18 sp (bodyLarge's 24 sp line height and
// 0.5 sp tracking kept), drawn at density 2.
describe("setupType", () => {
  it("is Fire's sp at density 2 on a 1920-wide window", () => {
    expect(setupType("headline", 1920)).toEqual({
      fontSize: 80,
      lineHeight: 80,
      letterSpacing: 0,
    });
    expect(setupType("body", 1920)).toEqual({
      fontSize: 40,
      lineHeight: 48,
      letterSpacing: 1,
    });
    expect(setupType("detail", 1920)).toEqual({
      fontSize: 36,
      lineHeight: 48,
      letterSpacing: 1,
    });
  });

  it("is Fire's sp as they are on a 960-wide window", () => {
    expect(setupType("headline", 960)).toEqual({
      fontSize: 40,
      lineHeight: 40,
      letterSpacing: 0,
    });
    expect(setupType("body", 960)).toEqual({
      fontSize: 20,
      lineHeight: 24,
      letterSpacing: 0.5,
    });
    expect(setupType("detail", 960)).toEqual({
      fontSize: 18,
      lineHeight: 24,
      letterSpacing: 0.5,
    });
  });
});

describe("Dark error", () => {
  it("is tv-material's dark error, as Fire's setup draws it", () => {
    expect(GUIDE_COLORS.dark.error).toBe("#F2B8B5");
  });
});

describe("Fire dp", () => {
  it("are two design px each, scaled by the window width", () => {
    expect(dpFor(1920)(640)).toBe(1280);
    expect(dpFor(960)(640)).toBe(640);
    expect(dpUnit(1920)).toBe(2);
    expect(dpUnit(960)).toBe(1);
  });
});
