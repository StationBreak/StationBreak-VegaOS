import React, { createContext, useContext, useMemo } from "react";
import { useWindowDimensions } from "react-native";
import {
  safeInsets,
  type Insets,
  type ScreenFit,
  type ScreenFitSetting,
} from "./screenFit";
import { useStoredPreference } from "./useStoredPreference";

// The viewer's screen fit for every screen under it (a stored preference, `useStoredPreference`). Where nothing provides it (tests, previews) it is Safe and changing it does nothing.

interface Value {
  readonly fit: ScreenFit;
  readonly setFit: (fit: ScreenFit) => void;
}

const ScreenFitContext = createContext<Value>({
  fit: "safe",
  setFit: () => undefined,
});

/** Nothing is drawn until the stored fit has been read, so a viewer who chose Edge never sees Safe margins first. */
export function ScreenFitHost({
  setting,
  children,
}: {
  readonly setting: ScreenFitSetting;
  readonly children: React.ReactNode;
}) {
  const { value, set, ready } = useStoredPreference<ScreenFit>(setting, "safe");
  const context = useMemo(() => ({ fit: value, setFit: set }), [value, set]);
  if (!ready) return null;
  return (
    <ScreenFitContext.Provider value={context}>
      {children}
    </ScreenFitContext.Provider>
  );
}

export const useScreenFit = (): Value => useContext(ScreenFitContext);

/** The margins of the window under the viewer's fit. */
export function useSafeInsets(): Insets {
  const { fit } = useScreenFit();
  const { width, height } = useWindowDimensions();
  return useMemo(() => safeInsets(width, height, fit), [width, height, fit]);
}

/** `useSafeInsets` as padding, for a screen whose content keeps to the safe area. */
export function useScreenPadding() {
  const { left, top, right, bottom } = useSafeInsets();
  return useMemo(
    () => ({
      paddingLeft: left,
      paddingTop: top,
      paddingRight: right,
      paddingBottom: bottom,
    }),
    [left, top, right, bottom],
  );
}
