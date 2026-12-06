import React from "react";
import { GuideThemeProvider } from "./GuideThemeContext";
import { ScreenFitProvider } from "./ScreenFitContext";
import type { GuideThemeSetting } from "./guideTheme";
import type { ScreenFitSetting } from "./screenFit";
import { useStoredPreference } from "./useStoredPreference";

/**
 * The viewer's stored preferences (the screen fit and the appearance), read TOGETHER: both reads start at once and nothing is drawn until
 * both have answered (or each has been given up on at `PREFERENCE_READ_LIMIT_MS`, so the first screen waits about a second at worst, not a
 * second for each). A viewer who chose Edge or Light never sees Safe or Dark first.
 */
export function ViewerPreferencesHost({
  settings,
  children,
}: {
  readonly settings: {
    readonly screenFit: ScreenFitSetting;
    readonly guideTheme: GuideThemeSetting;
  };
  readonly children: React.ReactNode;
}) {
  const fit = useStoredPreference(settings.screenFit, "safe");
  const theme = useStoredPreference(settings.guideTheme, "dark");
  if (!fit.ready || !theme.ready) return null;
  return (
    <ScreenFitProvider fit={fit.value} setFit={fit.set}>
      <GuideThemeProvider theme={theme.value} setTheme={theme.set}>
        {children}
      </GuideThemeProvider>
    </ScreenFitProvider>
  );
}
