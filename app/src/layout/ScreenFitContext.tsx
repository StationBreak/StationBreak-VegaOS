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

/** How long the first screen waits for the stored fit. */
export const FIT_READ_LIMIT_MS = 1000;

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
  // Nothing is drawn until the stored fit has been read (it never throws), so a viewer who chose Edge never sees Safe margins first. A
  // store that does not answer in `FIT_READ_LIMIT_MS` is given up on: the app draws with Safe, and the answer, if it comes, still applies.
  const [ready, setReady] = useState(false);
  // A choice made before the stored one has been read stands: the read does not overwrite it.
  const chosen = useRef(false);
  useEffect(() => {
    let current = true;
    const limit = setTimeout(() => {
      if (current) setReady(true);
    }, FIT_READ_LIMIT_MS);
    setting.load().then((stored) => {
      clearTimeout(limit);
      if (!current) return;
      if (!chosen.current) setFitState(stored);
      setReady(true);
    });
    return () => {
      current = false;
      clearTimeout(limit);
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
  if (!ready) return null;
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
