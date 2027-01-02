// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The setup screens that stand on The Set's slate (Fire feature/onboarding SetupScaffold.kt at cf592f27, its `Centre` and `Split`
// stages): the tube and its backdrop under Fire's dark wash, Stan, and the stacked wordmark over the screen's own lines. The launch
// check is centred, with no sign-off row; the first sync has Stan on the left and the lines on the right.
import React from "react";
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type TextStyle,
} from "react-native";
import {
  Defs,
  RadialGradient,
  Rect,
  Stop,
  Svg,
} from "@amazon-devices/react-native-svg";
import { DESIGN_WIDTH, dpFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { SET_COLORS, SET_WASH } from "../layout/setTheme";
import { setFontFor } from "../layout/setType";
import { useSetupType } from "../layout/useSetupType";
import { SetWordmark } from "../set/SetWordmark";
import { SlateScaffold } from "../set/SlateScaffold";
import { TUBES, tubeBounds } from "../set/tubeGeometry";
import { StanStand } from "../stan/StanHost";
import type { StanCue } from "../stan/stanCues";
import { useDoze } from "../stan/useDoze";

/** Fire's `ContentWidth` and `StackedWordmarkHeight` (dp), and its `Gap`. */
const CONTENT_WIDTH = 480;
const WORDMARK_HEIGHT = 80;
const GAP = 24;

/** The headline (Jost), body and muted lines of a slate stage, at the setup sizes. */
export function useSlateText(): Record<
  "headline" | "body" | "muted",
  TextStyle
> {
  const type = useSetupType();
  const set = SET_COLORS[useGuideTheme().theme];
  const body = {
    ...type.body,
    fontFamily: setFontFor("PlusJakartaSans", "400"),
    color: set.textPrimary,
  };
  return {
    headline: {
      ...type.headline,
      fontFamily: setFontFor("Jost", "700"),
      color: set.textPrimary,
    },
    body,
    muted: { ...body, color: set.textSecondary },
  };
}

/** Fire's `WASH`: a circle from the middle to the shorter side's half, 30% to 55% of a near-black green. */
function Wash() {
  const k = useWindowDimensions().width / DESIGN_WIDTH;
  const bounds = tubeBounds(TUBES.slate);
  const width = bounds.width * k;
  const height = bounds.height * k;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden>
      <Svg width={width} height={height}>
        <Defs>
          <RadialGradient
            id="setupWash"
            gradientUnits="userSpaceOnUse"
            cx={width / 2}
            cy={height / 2}
            r={Math.min(width, height) / 2}
          >
            <Stop offset={0} stopColor={SET_WASH} stopOpacity={0.3} />
            <Stop offset={0.5} stopColor={SET_WASH} stopOpacity={0.42} />
            <Stop offset={1} stopColor={SET_WASH} stopOpacity={0.55} />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={height} fill="url(#setupWash)" />
      </Svg>
    </View>
  );
}

export const SetupSlate = ({
  stage,
  cue,
  children,
}: {
  readonly stage: "centre" | "split";
  readonly cue: StanCue;
  readonly children: React.ReactNode;
}) => {
  const dp = dpFor(useWindowDimensions().width);
  const insets = useSafeInsets();
  const stan = useDoze(cue) ?? cue;
  const split = stage === "split";
  const gap = { gap: dp(GAP) };
  return (
    <SlateScaffold signOff={split}>
      <Wash />
      <View
        style={[
          styles.fill,
          split ? styles.split : styles.centre,
          split
            ? { paddingLeft: insets.left, paddingRight: insets.right }
            : gap,
        ]}
        testID="setup-slate"
      >
        <View style={split && styles.half}>
          <StanStand cue={stan} />
        </View>
        <View style={split && styles.half}>
          <View
            style={[
              gap,
              split
                ? { width: "100%", maxWidth: dp(CONTENT_WIDTH) }
                : styles.centre,
            ]}
          >
            <SetWordmark layout="stacked" height={WORDMARK_HEIGHT * 2} />
            {children}
          </View>
        </View>
      </View>
    </SlateScaffold>
  );
};

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFillObject, justifyContent: "center" },
  centre: { alignItems: "center" },
  split: { flexDirection: "row" },
  half: { flex: 1, justifyContent: "center", alignItems: "center" },
});
