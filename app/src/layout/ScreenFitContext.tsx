import React, { createContext, useContext, useMemo } from "react";
import { useWindowDimensions } from "react-native";
import { safeInsets, type Insets, type ScreenFit } from "./screenFit";

// The viewer's screen fit for every screen under it (a stored preference, read with the others by `ViewerPreferencesHost`). Where nothing provides it (tests, previews) it is Safe and changing it does nothing.

interface Value {
  readonly fit: ScreenFit;
  readonly setFit: (fit: ScreenFit) => void;
}

const ScreenFitContext = createContext<Value>({
  fit: "safe",
  setFit: () => undefined,
});

/** Gives the screens under it the viewer's fit (the host, `ViewerPreferencesHost`, reads it and draws nothing until it has). */
export function ScreenFitProvider({
  fit,
  setFit,
  children,
}: Value & { readonly children: React.ReactNode }) {
  const context = useMemo(() => ({ fit, setFit }), [fit, setFit]);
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
