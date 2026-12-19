// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { Stan } from "./Stan";
import { STAN_VIEW_BOX } from "./stanArt";
import { POSE_OF_MOOD, type StanCue, type StanMood } from "./stanCues";
import { HOP, HOST_BOB, hopAt, keys, POP } from "./stanMotion";
import { useLoop, useReducedMotion } from "./useLoop";
import { STAN_COLORS, STAN_VOICE } from "./stanStyle";

// Stan as a host (the Fire app's `StanHost`): his pose for the cue's mood, bobbing as the mood does (Pleased hops once first), and the cue's line
// in a speech bubble above him that pops in, none for a null or blank line. Decoration, never the message: no accessibility, no focus, no touches;
// the screen's own text says everything. Not ported: his blink, ears and talking mouth (one picture per pose), the cross-fade between moods
// (a mood change cuts), Dozing.

export const STAN_WIDTH = 320;
const BUBBLE_MAX_WIDTH = 320;
const TAIL = { width: 20, height: 10 } as const;

/** Whether the bubble has anything to say: not for a null or blank line. */
export const hasLine = (cue: StanCue): boolean =>
  cue.line !== null && cue.line.trim() !== "";

export const StanHost = ({ cue }: { readonly cue: StanCue }) => {
  return (
    <View
      style={styles.host}
      pointerEvents="none"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      accessible={false}
    >
      {hasLine(cue) && <Bubble line={cue.line ?? ""} />}
      <Figure mood={cue.mood} />
    </View>
  );
};

/** The bubble: a new line pops it in from 90% over 160 ms, from the tip of its tail (none with reduce motion). */
function Bubble({ line }: { readonly line: string }) {
  const reduced = useReducedMotion();
  const pop = useRef(new Animated.Value(POP.from)).current;
  useEffect(() => {
    if (reduced) {
      pop.setValue(1);
      return undefined;
    }
    pop.setValue(POP.from);
    const run = Animated.timing(pop, {
      toValue: 1,
      duration: POP.ms,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [pop, line, reduced]);
  const { theme } = useGuideTheme();
  const paint = STAN_COLORS[theme];
  return (
    <Animated.View
      style={[
        styles.bubble,
        { transform: [{ scale: pop }], transformOrigin: ["50%", "100%", 0] },
      ]}
    >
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
        {line}
      </Text>
      <Svg width={TAIL.width} height={TAIL.height} style={styles.tail}>
        <Path
          d={`M0 0 L${TAIL.width} 0 L${TAIL.width / 2} ${TAIL.height} Z`}
          fill={paint.cream}
        />
      </Svg>
    </Animated.View>
  );
}

/** Stan in his mood's pose, lifted and lowered as Fire's host is (`bob`), in his own units scaled to `STAN_WIDTH`. */
function Figure({ mood }: { readonly mood: StanMood }) {
  const still = useReducedMotion();
  const unit = STAN_WIDTH / STAN_VIEW_BOX.width;
  const bob = HOST_BOB[mood];
  const loop = useLoop(bob.periodMs, still);
  const hop = useRef(new Animated.Value(1)).current;
  const hops = mood === "pleased" && !still;
  useEffect(() => {
    hop.setValue(1);
    if (!hops) return undefined;
    hop.setValue(0);
    const run = Animated.timing(hop, {
      toValue: 1,
      duration: HOP.totalMs,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [hop, hops]);
  const lift = (f: (v: number) => number) => {
    const k = keys(f);
    return {
      inputRange: k.inputRange,
      outputRange: k.outputRange.map((n) => n * unit),
    };
  };
  return (
    <Animated.View
      style={{
        transform: [
          { translateY: hop.interpolate(lift(hopAt)) },
          { translateY: loop.interpolate(lift(bob.y)) },
        ],
      }}
    >
      <Stan pose={POSE_OF_MOOD[mood]} width={STAN_WIDTH} />
    </Animated.View>
  );
}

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
