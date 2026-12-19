import { useWindowDimensions } from "react-native";
import { dpFor } from "./designScale";
import { useGuideColors } from "./GuideThemeContext";
import type { GuideColors } from "./guideTheme";

type Make<T> = (colors: GuideColors, dp: (dp: number) => number) => T;

// As `useThemedStyles`, for sheets written in Fire's dp: `dp(n)` is n dp at density 2, scaled to the window's width. One sheet per
// `make`, palette and width.
const cache = new WeakMap<object, Map<number, WeakMap<GuideColors, unknown>>>();

export function useScaledStyles<T extends object>(make: Make<T>): T {
  const colors = useGuideColors();
  const { width } = useWindowDimensions();
  let byWidth = cache.get(make);
  if (byWidth === undefined) {
    byWidth = new Map();
    cache.set(make, byWidth);
  }
  let byColors = byWidth.get(width);
  if (byColors === undefined) {
    byColors = new WeakMap();
    byWidth.set(width, byColors);
  }
  let sheet = byColors.get(colors) as T | undefined;
  if (sheet === undefined) {
    sheet = make(colors, dpFor(width));
    byColors.set(colors, sheet);
  }
  return sheet;
}
