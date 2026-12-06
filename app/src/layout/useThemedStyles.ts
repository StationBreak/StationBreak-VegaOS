import { useMemo } from "react";
import { useGuideColors } from "./GuideThemeContext";
import type { GuideColors } from "./guideTheme";

/**
 * The styles of a screen under the viewer's palette: `make` is a module-level function of the colours (it returns a `StyleSheet.create`)
 * and its sheet is built again only when the theme changes.
 */
export function useThemedStyles<T>(make: (colors: GuideColors) => T): T {
  const colors = useGuideColors();
  return useMemo(() => make(colors), [make, colors]);
}
