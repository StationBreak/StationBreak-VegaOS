// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { pictureRect } from "./pictureRect";
import { safeInsets } from "./screenFit";

describe("the guide's picture place", () => {
  it("is the safe area's top-right, 48% wide and 16:9 (Fire's 960 x 540 dp case, scaled to 1920 x 1080)", () => {
    const insets = safeInsets(1920, 1080, "safe"); // 96 px at the sides, 54 above and below
    const rect = pictureRect(1920, insets);
    expect(rect.width).toBeCloseTo(1728 * 0.48, 5);
    expect(rect.height).toBeCloseTo((1728 * 0.48 * 9) / 16, 5);
    expect(rect.left + rect.width).toBe(1920 - 96);
    expect(rect.top).toBe(54);
  });

  it("follows the Edge fit's smaller margins", () => {
    const insets = safeInsets(1920, 1080, "edge");
    const rect = pictureRect(1920, insets);
    expect(rect.left + rect.width).toBe(1920 - insets.right);
    expect(rect.top).toBe(insets.top);
    expect(rect.width).toBeCloseTo((1920 - 2 * insets.left) * 0.48, 5);
  });
});
