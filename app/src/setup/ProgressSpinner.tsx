// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useState } from "react";
import { Animated, StyleSheet, useWindowDimensions, View } from "react-native";
import { Circle, Svg } from "@amazon-devices/react-native-svg";
import { dpFor } from "../layout/designScale";
import { useGuideColors } from "../layout/GuideThemeContext";
import { useLoop, useReducedMotion } from "../stan/useLoop";
import { BodyText } from "./SetupFrame";

// Fire's `ProgressSpinner` (feature/onboarding/.../server/ProgressSpinner.kt): 28 dp square, a 4 dp round-capped arc of 270 degrees in the
// text colour (`onSurface`), one turn in 1100 ms, linear. With animations off it is held still at turn 0 (Fire `LocalMotionReduced`).
const SIZE = 28;
const STROKE = 4;
const ARC_TURNS = 270 / 360;
const TURN_MS = 1100;
/** Fire `SPINNER_DELAY_MS`: Testing and Signing in show the text at once and the spinner only if they take longer. */
export const SPINNER_DELAY_MS = 400;
/** Fire `TightGap`. */
const GAP = 12;

/**
 * A small indeterminate spinner. `label` is for a spinner with no text beside it; otherwise leave it off so it is read out once. `color`, `sizeDp`,
 * `stroke` and `turnMs` are for a screen whose Fire spinner differs from setup's (live TV's transport strip).
 */
export const ProgressSpinner = ({
  label,
  color,
  sizeDp = SIZE,
  stroke = STROKE,
  turnMs = TURN_MS,
}: {
  readonly label?: string;
  readonly color?: string;
  readonly sizeDp?: number;
  readonly stroke?: number;
  readonly turnMs?: number;
}) => {
  const text = useGuideColors().textPrimary;
  const size = dpFor(useWindowDimensions().width)(sizeDp);
  const reduced = useReducedMotion();
  const turn = useLoop(turnMs, reduced);
  const radius = (sizeDp - stroke) / 2;
  const round = 2 * Math.PI * radius;
  const arc = (
    <Svg width={size} height={size} viewBox={`0 0 ${sizeDp} ${sizeDp}`}>
      <Circle
        cx={sizeDp / 2}
        cy={sizeDp / 2}
        r={radius}
        fill="none"
        stroke={color ?? text}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${round * ARC_TURNS} ${round}`}
      />
    </Svg>
  );
  const described =
    label === undefined ? {} : { accessible: true, "aria-label": label };
  return reduced ? (
    <View testID="progress-spinner" {...described}>
      {arc}
    </View>
  ) : (
    <Animated.View
      testID="progress-spinner"
      {...described}
      style={{
        transform: [
          {
            rotate: turn.interpolate({
              inputRange: [0, 1],
              outputRange: ["0deg", "360deg"],
            }),
          },
        ],
      }}
    >
      {arc}
    </Animated.View>
  );
};

/**
 * A status line: the spinner beside the text, as Fire's `Progress`, `TestingStatus`, `SigningInStatus`, `LoadingStatus`, `SwitchingStatus` and the
 * Quick Connect wait. With `delayMs` the text is there at once and the spinner joins it after that long. A polite live region, so the text is
 * announced when it appears.
 */
export const StatusLine = ({
  text,
  muted = false,
  delayMs = 0,
  label,
  testID,
}: {
  readonly text: string;
  readonly muted?: boolean;
  readonly delayMs?: number;
  readonly label?: string;
  readonly testID?: string;
}) => {
  const gap = dpFor(useWindowDimensions().width)(GAP);
  const [spinning, setSpinning] = useState(delayMs === 0);
  useEffect(() => {
    if (delayMs === 0) return undefined;
    const id = setTimeout(() => setSpinning(true), delayMs);
    return () => clearTimeout(id);
  }, [delayMs]);
  return (
    <View aria-live="polite" style={[styles.row, { gap }]} testID={testID}>
      {spinning && <ProgressSpinner label={label} />}
      <BodyText muted={muted}>{text}</BodyText>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
});
