import React, { createContext, useContext, useMemo } from "react";
import {
  GUIDE_COLORS,
  type GuideColors,
  type GuideTheme,
  type GuideThemeSetting,
} from "./guideTheme";
import { useStoredPreference } from "./useStoredPreference";

// The viewer's appearance for every screen under it (a stored preference, `useStoredPreference`). Where nothing provides it (tests,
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

/** Nothing is drawn until the stored theme has been read, so a viewer who chose Light never sees Dark first. */
export function GuideThemeHost({
  setting,
  children,
}: {
  readonly setting: GuideThemeSetting;
  readonly children: React.ReactNode;
}) {
  const { value, set, ready } = useStoredPreference<GuideTheme>(
    setting,
    "dark",
  );
  const context = useMemo(
    () => ({ theme: value, colors: GUIDE_COLORS[value], setTheme: set }),
    [value, set],
  );
  if (!ready) return null;
  return (
    <GuideThemeContext.Provider value={context}>
      {children}
    </GuideThemeContext.Provider>
  );
}

export const useGuideTheme = (): Value => useContext(GuideThemeContext);

/** The palette of the viewer's theme. */
export const useGuideColors = (): GuideColors => useGuideTheme().colors;
