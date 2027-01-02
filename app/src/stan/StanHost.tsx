// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { dpUnit } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { Stan } from "./Stan";
import { STAN_VIEW_BOX } from "./stanArt";
import { SleepZs } from "./SleepZs";
import { type StanCue, type StanMood } from "./stanCues";
import {
  FADE,
  HOP,
  HOST_BOB,
  hopAt,
  keys,
  POP,
  SLEEP,
  sineKeys,
  TALK,
} from "./stanMotion";
import { STAN_COLORS, STAN_VOICE } from "./stanStyle";
import { useLoop, useReducedMotion } from "./useLoop";

// Stan as a host (the Fire app's `StanHost`): his mood, made of parts that move as Fire's do (ears, arms, a blink, eyes that look about, a mouth that
// talks while a new line is up), bobbing as the mood does (Pleased hops once first), cross-fading when the mood changes, and the cue's line in a
// speech bubble above him that pops in: none for a null or blank line, nor while he dozes. Decoration, never the message: no accessibility, no focus,
// no touches; the screen's own text says everything.

export const STAN_WIDTH = 320;
const BUBBLE_MAX_WIDTH = 320;
const TAIL = { width: 20, height: 10 } as const;

/** Whether the bubble has anything to say: not for a null or blank line, and never while he dozes. */
export const hasLine = (cue: StanCue): boolean =>
  cue.mood !== "dozing" && cue.line !== null && cue.line.trim() !== "";

export const StanHost = ({ cue }: { readonly cue: StanCue }) => {
  const reduced = useReducedMotion();
  const says = hasLine(cue) ? (cue.line ?? "") : null;
  // A new line has him talk for a moment, in whatever mood he is in (not with reduce motion).
  const [talking, setTalking] = useState(false);
  useEffect(() => {
    setTalking(says !== null && !reduced);
    if (says === null || reduced) return undefined;
    const id = setTimeout(() => setTalking(false), TALK.ms);
    return () => clearTimeout(id);
  }, [says, reduced]);
  return (
    <View
      style={styles.host}
      pointerEvents="none"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      accessible={false}
    >
      {says !== null && <Bubble line={says} />}
      <Figure mood={cue.mood} talking={talking} still={reduced} />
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

const HEIGHT = (STAN_WIDTH * STAN_VIEW_BOX.height) / STAN_VIEW_BOX.width;
const UNIT = STAN_WIDTH / STAN_VIEW_BOX.width;

/** Stan in `mood`, cross-fading from the one before it (Fire `Crossfade`, 200 ms; a cut with reduce motion). */
function Figure({
  mood,
  talking,
  still,
}: {
  readonly mood: StanMood;
  readonly talking: boolean;
  readonly still: boolean;
}) {
  const [shown, setShown] = useState(mood);
  const [leaving, setLeaving] = useState<StanMood | null>(null);
  const fade = useRef(new Animated.Value(1)).current;
  if (shown !== mood) {
    setLeaving(still ? null : shown);
    setShown(mood);
  }
  useEffect(() => {
    if (leaving === null) return undefined;
    fade.setValue(0);
    const run = Animated.timing(fade, {
      toValue: 1,
      duration: FADE.ms,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    run.start(({ finished }) => finished && setLeaving(null));
    return () => run.stop();
  }, [fade, leaving]);
  const out = fade.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  return (
    <View style={{ width: STAN_WIDTH, height: HEIGHT }}>
      {leaving !== null && (
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: out }]}>
          <MoodFigure mood={leaving} talking={false} still={still} />
        </Animated.View>
      )}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { opacity: leaving === null ? 1 : fade },
        ]}
      >
        <MoodFigure mood={shown} talking={talking} still={still} />
      </Animated.View>
    </View>
  );
}

/** Stan in his mood, lifted and lowered as Fire's host is (`bob`), in his own units scaled to `STAN_WIDTH`; a dozing one breathes and has his Zs. */
function MoodFigure({
  mood,
  talking,
  still,
}: {
  readonly mood: StanMood;
  readonly talking: boolean;
  readonly still: boolean;
}) {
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
      outputRange: k.outputRange.map((n) => n * UNIT),
    };
  };
  const dozing = mood === "dozing";
  const origin = [-STAN_VIEW_BOX.x * UNIT, -STAN_VIEW_BOX.y * UNIT] as const;
  return (
    <Animated.View
      style={{
        width: STAN_WIDTH,
        height: HEIGHT,
        transform: [
          { translateY: hop.interpolate(lift(hopAt)) },
          { translateY: loop.interpolate(lift(bob.y)) },
          ...(dozing
            ? [
                {
                  scaleY: loop.interpolate(
                    sineKeys(1 - SLEEP.squash, 1 + SLEEP.squash),
                  ),
                },
              ]
            : []),
        ],
        // Stretched from his middle, as Fire's `sy` is.
        transformOrigin: [origin[0], origin[1], 0],
      }}
    >
      <Stan
        pose={mood}
        width={STAN_WIDTH}
        // Laid out in Fire's dp (`StanCorner` scales it to the window).
        dp={1}
        still={still}
        talking={talking}
      />
      {dozing && <SleepZs u={UNIT} origin={origin} still={still} />}
    </Animated.View>
  );
}

/**
 * Stan standing in a screen's own layout (the slate's centred and split stages), at the window's scale. The box is his figure's;
 * a bubble stands above it, as in the corner.
 */
export const StanStand = ({ cue }: { readonly cue: StanCue }) => {
  const { width } = useWindowDimensions();
  const k = dpUnit(width);
  return (
    <View
      style={{ width: STAN_WIDTH * k, height: HEIGHT * k }}
      pointerEvents="none"
    >
      <View
        style={[
          styles.stand,
          {
            left: (STAN_WIDTH * (k - 1)) / 2,
            transform: [{ scale: k }],
            transformOrigin: "50% 100%",
          },
        ]}
      >
        <StanHost cue={cue} />
      </View>
    </View>
  );
};

/**
 * Stan in the bottom-right corner of a screen, inside the safe area, over the content's right edge (which the screen keeps clear: a
 * column of `STAN_WIDTH`). Lay it as a sibling of the screen's content in a full-size `View`.
 */
export const StanCorner = ({ cue }: { readonly cue: StanCue | null }) => {
  const { right, bottom } = useSafeInsets();
  const { width } = useWindowDimensions();
  if (cue === null) return null;
  // Drawn in Fire's dp, then grown about the corner to the window (dp at density 2, as everything else is), so he stays in his column.
  const k = dpUnit(width);
  return (
    <View
      style={[
        styles.corner,
        {
          right,
          bottom,
          transform: [{ scale: k }],
          transformOrigin: "100% 100%",
        },
      ]}
      pointerEvents="none"
    >
      <StanHost cue={cue} />
    </View>
  );
};

const styles = StyleSheet.create({
  host: { width: STAN_WIDTH, alignItems: "center" },
  corner: { position: "absolute" },
  stand: { position: "absolute", bottom: 0 },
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
