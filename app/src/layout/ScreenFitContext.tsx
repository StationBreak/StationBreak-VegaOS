import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useWindowDimensions } from "react-native";
import {
  safeInsets,
  type Insets,
  type ScreenFit,
  type ScreenFitSetting,
} from "./screenFit";

// The viewer's screen fit for every screen under it: loaded from the store once, changed with `setFit` (stored best effort, as the
// libraries and channel choices are). Where nothing provides it (tests, previews) it is Safe and changing it does nothing.

interface Value {
  readonly fit: ScreenFit;
  readonly setFit: (fit: ScreenFit) => void;
}

const ScreenFitContext = createContext<Value>({
  fit: "safe",
  setFit: () => undefined,
});

export function ScreenFitHost({
  setting,
  children,
}: {
  readonly setting: ScreenFitSetting;
  readonly children: React.ReactNode;
}) {
  const [fit, setFitState] = useState<ScreenFit>("safe");
  // A choice made before the stored one has been read stands: the read does not overwrite it.
  const chosen = useRef(false);
  useEffect(() => {
    let current = true;
    setting.load().then((stored) => {
      if (current && !chosen.current) setFitState(stored);
    });
    return () => {
      current = false;
    };
  }, [setting]);
  const setFit = useCallback(
    (next: ScreenFit) => {
      chosen.current = true;
      setFitState(next);
      setting.save(next).catch(() => undefined);
    },
    [setting],
  );
  const value = useMemo(() => ({ fit, setFit }), [fit, setFit]);
  return (
    <ScreenFitContext.Provider value={value}>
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
