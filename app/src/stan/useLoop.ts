// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing } from "react-native";
import { stillValue } from "./stanMotion";

/**
 * The viewer's "reduce motion" (React Native's `AccessibilityInfo`), as Fire reads "Remove animations" (`LocalMotionReduced`). Motion is on until
 * the system answers; if Vega OS never answers, Stan keeps moving.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => live && setReduced(on))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      setReduced,
    );
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/**
 * A value that runs 0 to 1 over `periodMs`, again and again, on the native driver, from the moment this mounts; stopped when it unmounts. With
 * `still` it holds Fire's reduced-motion frame (t = 3 s) and nothing runs.
 */
export function useLoop(periodMs: number, still: boolean): Animated.Value {
  const value = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) {
      value.setValue(stillValue(periodMs));
      return undefined;
    }
    value.setValue(0);
    const loop = Animated.loop(
      Animated.timing(value, {
        toValue: 1,
        duration: periodMs,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [value, periodMs, still]);
  return value;
}
