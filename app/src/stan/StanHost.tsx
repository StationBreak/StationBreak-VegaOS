// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { Stan } from "./Stan";
import { POSE_OF_MOOD, type StanCue } from "./stanCues";
import { STAN_COLORS, STAN_VOICE } from "./stanStyle";

// Stan as a host (the Fire app's `StanHost`): his pose for the cue's mood and the cue's line in a speech bubble above him, none for a
// null or blank line. Decoration, never the message: no accessibility, no focus, no touches; the screen's own text says everything.

export const STAN_WIDTH = 320;
const BUBBLE_MAX_WIDTH = 320;
const TAIL = { width: 20, height: 10 } as const;

/** Whether the bubble has anything to say: not for a null or blank line. */
export const hasLine = (cue: StanCue): boolean =>
  cue.line !== null && cue.line.trim() !== "";

export const StanHost = ({ cue }: { readonly cue: StanCue }) => {
  const { theme } = useGuideTheme();
  const paint = STAN_COLORS[theme];
  return (
    <View
      style={styles.host}
      pointerEvents="none"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      accessible={false}
    >
      {hasLine(cue) && (
        <View style={styles.bubble}>
          <Text
            style={[
              styles.line,
              {
                backgroundColor: paint.cream,
                color: paint.ink,
                fontFamily: STAN_VOICE.fontFamily,
                fontSize: STAN_VOICE.bubbleFontSize,
              },
            ]}
          >
            {cue.line}
          </Text>
          <Svg width={TAIL.width} height={TAIL.height} style={styles.tail}>
            <Path
              d={`M0 0 L${TAIL.width} 0 L${TAIL.width / 2} ${TAIL.height} Z`}
              fill={paint.cream}
            />
          </Svg>
        </View>
      )}
      <Stan pose={POSE_OF_MOOD[cue.mood]} width={STAN_WIDTH} />
    </View>
  );
};

/**
 * Stan in the bottom-right corner of a screen, inside the safe area, over the content's right edge (which the screen keeps clear: a
 * column of `STAN_WIDTH`). Lay it as a sibling of the screen's content in a full-size `View`.
 */
export const StanCorner = ({ cue }: { readonly cue: StanCue | null }) => {
  const { right, bottom } = useSafeInsets();
  if (cue === null) return null;
  return (
    <View style={[styles.corner, { right, bottom }]} pointerEvents="none">
      <StanHost cue={cue} />
    </View>
  );
};

const styles = StyleSheet.create({
  host: { width: STAN_WIDTH, alignItems: "center" },
  corner: { position: "absolute" },
  bubble: { maxWidth: BUBBLE_MAX_WIDTH, alignItems: "center" },
  line: {
    textAlign: "center",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
    overflow: "hidden",
  },
  // Tucked a pixel up under the box, so no seam shows between the two.
  tail: { marginTop: -1 },
});
