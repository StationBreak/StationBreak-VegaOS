import { scaleFor } from "../layout/designScale";
import { safeInsets, type ScreenFit } from "../layout/screenFit";
import { guideVertical, type GuideVertical } from "./guideInsets";

const total = (v: GuideVertical) =>
  v.menuTop + v.detailsTop + v.detailsBottom + v.gridTop + v.gridBottom;
/** The vertical paddings the guide had before the fit: menu top 32, three gaps of 24, grid bottom 24. */
const before = (s: (px: number) => number) => s(32) + 3 * s(24) + s(24);

describe("the guide's vertical paddings under the screen fit", () => {
  const cases: [number, number][] = [
    [1920, 1080],
    [1280, 720],
    [3840, 2160],
  ];

  it("a Safe screen's stack is no taller than before, to within rounding, at 1080, 720 and 2160", () => {
    for (const [w, h] of cases) {
      const s = scaleFor(w);
      const v = guideVertical(s, safeInsets(w, h, "safe"));
      expect(total(v)).toBeLessThanOrEqual(before(s) + 2);
      // The fit's own margins are kept: the menu row at the top, the grid at the bottom.
      expect(v.menuTop).toBe(safeInsets(w, h, "safe").top);
      expect(v.gridBottom).toBe(safeInsets(w, h, "safe").bottom);
    }
  });

  it("takes the growth out of the gaps only, none below zero, and the gaps stay a little open at 1080 Safe", () => {
    const s = scaleFor(1920);
    const v = guideVertical(s, safeInsets(1920, 1080, "safe"));
    for (const gap of [v.detailsTop, v.detailsBottom, v.gridTop]) {
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(s(24));
    }
    expect(v.detailsTop).toBeGreaterThan(0);
  });

  it("an Edge screen has smaller margins, so nothing is taken from the gaps", () => {
    for (const [w, h] of cases) {
      const s = scaleFor(w);
      const insets = safeInsets(w, h, "edge" as ScreenFit);
      const v = guideVertical(s, insets);
      expect([v.detailsTop, v.detailsBottom, v.gridTop]).toEqual([
        s(24),
        s(24),
        s(24),
      ]);
      expect(total(v)).toBeLessThanOrEqual(before(s));
    }
  });

  it("never goes negative even when the margins are huge", () => {
    const s = scaleFor(1920);
    const v = guideVertical(s, { left: 0, top: 400, right: 0, bottom: 400 });
    expect([v.detailsTop, v.detailsBottom, v.gridTop]).toEqual([0, 0, 0]);
  });
});
