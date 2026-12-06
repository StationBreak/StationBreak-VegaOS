import { useGuideColors } from "./GuideThemeContext";
import type { GuideColors } from "./guideTheme";

// The sheets are cached per `make` and palette: the many Rows, Actions, Buttons and Fields of a screen (a list of channels draws hundreds)
// share one sheet instead of each building its own, and a theme change builds each once.
const cache = new WeakMap<object, WeakMap<GuideColors, unknown>>();

/**
 * The styles of a screen under the viewer's palette: `make` is a module-level function of the colours (it returns a `StyleSheet.create`).
 */
export function useThemedStyles<T extends object>(
  make: (colors: GuideColors) => T,
): T {
  const colors = useGuideColors();
  let byColors = cache.get(make);
  if (byColors === undefined) {
    byColors = new WeakMap();
    cache.set(make, byColors);
  }
  let sheet = byColors.get(colors) as T | undefined;
  if (sheet === undefined) {
    sheet = make(colors);
    byColors.set(colors, sheet);
  }
  return sheet;
}
