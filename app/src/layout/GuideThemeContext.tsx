import React, { createContext, useContext, useMemo } from "react";
import { GUIDE_COLORS, type GuideColors, type GuideTheme } from "./guideTheme";

// The viewer's appearance for every screen under it (a stored preference, read with the others by `ViewerPreferencesHost`). Where nothing provides it (tests,
// previews) it is Dark and changing it does nothing.

interface Value {
  readonly theme: GuideTheme;
  readonly colors: GuideColors;
  readonly setTheme: (theme: GuideTheme) => void;
}

const GuideThemeContext = createContext<Value>({
  theme: "dark",
  colors: GUIDE_COLORS.dark,
  setTheme: () => undefined,
});

/** Gives the screens under it the viewer's appearance (the host, `ViewerPreferencesHost`, reads it and draws nothing until it has). */
export function GuideThemeProvider({
  theme,
  setTheme,
  children,
}: Pick<Value, "theme" | "setTheme"> & { readonly children: React.ReactNode }) {
  const context = useMemo(
    () => ({ theme, colors: GUIDE_COLORS[theme], setTheme }),
    [theme, setTheme],
  );
  return (
    <GuideThemeContext.Provider value={context}>
      {children}
    </GuideThemeContext.Provider>
  );
}

/** The screens under it draw with `colors` in place of the theme's palette (a screen in The set's colours). */
export function GuideColorsOverride({
  colors,
  children,
}: {
  readonly colors: GuideColors;
  readonly children: React.ReactNode;
}) {
  const outer = useContext(GuideThemeContext);
  const context = useMemo(() => ({ ...outer, colors }), [outer, colors]);
  return (
    <GuideThemeContext.Provider value={context}>
      {children}
    </GuideThemeContext.Provider>
  );
}

export const useGuideTheme = (): Value => useContext(GuideThemeContext);

/** The palette of the viewer's theme. */
export const useGuideColors = (): GuideColors => useGuideTheme().colors;
