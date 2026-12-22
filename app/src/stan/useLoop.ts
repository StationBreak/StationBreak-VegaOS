// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing } from "react-native";
import { stillValue } from "./stanMotion";

/** Inside it Stan holds the frame his loops were at this many ms after they started, whatever the viewer's setting (Fire's `freezeAt`). */
export const StanFrozen = createContext<number | null>(null);

/**
 * The viewer's "reduce motion" (React Native's `AccessibilityInfo`), as Fire reads "Remove animations" (`LocalMotionReduced`). Motion is on until
 * the system answers; if Vega OS never answers, Stan keeps moving.
 */
export function useReducedMotion(): boolean {
  const frozen = useContext(StanFrozen) !== null;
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
  return reduced || frozen;
}

/** Runs `value` 0 to 1 over `periodMs`, again and again, on the native driver; returns what stops it. With `still` it holds one frame instead. */
function run(
  value: Animated.Value,
  periodMs: number,
  still: boolean,
  at: number | null,
) {
  if (still) {
    value.setValue(stillValue(periodMs, at ?? undefined));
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
}

/**
 * A value that runs 0 to 1 over `periodMs`, again and again, on the native driver, from the moment this mounts; stopped when it unmounts. With
 * `still` it holds Fire's reduced-motion frame (t = 3 s), or the frozen one (`StanFrozen`), and nothing runs.
 */
export function useLoop(periodMs: number, still: boolean): Animated.Value {
  const value = useRef(new Animated.Value(0)).current;
  const at = useContext(StanFrozen);
  useEffect(
    () => run(value, periodMs, still, at),
    [value, periodMs, still, at],
  );
  return value;
}

/** Runs a loop `value` (of `Stan`'s bank) for as long as this is mounted: one loop to a period, however many parts read it, and only the periods a pose needs. */
export function Clock({
  value,
  periodMs,
  still,
}: {
  readonly value: Animated.Value;
  readonly periodMs: number;
  readonly still: boolean;
}): null {
  const at = useContext(StanFrozen);
  useEffect(
    () => run(value, periodMs, still, at),
    [value, periodMs, still, at],
  );
  return null;
}
