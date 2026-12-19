// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { Animated, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { Stan } from "./Stan";
import { STAN_VIEW_BOX } from "./stanArt";
import {
  MOON,
  NO_SIGNAL_BOB,
  POSE_OF_SCENE,
  SCENE_REST,
  SLATE,
  SLEEP,
  SLEEP_ZS,
  SPARK,
  SPARKS,
  sawKeys,
  sineKeys,
  sparkPhase,
  STANDBY_BOB,
  STARS,
  starPath,
  TROUBLE_SHAKE,
  TROUBLE_TURN,
  TWINKLE,
  twinklePhase,
  type Keys,
  type StanScene as Scene,
  Z_START,
  zAt,
} from "./stanMotion";
import { STAN_COLORS, STAN_VOICE } from "./stanStyle";
import { useLoop, useReducedMotion } from "./useLoop";

// A station card's Stan, moving as the Fire's scene does (`StanScenes.kt`): the whole figure sways, breathes or shakes, the Zs drift off the
// sleeper, the moon's stars twinkle, the sparks pulse. Everything is a transform or an opacity on the native driver, driven by one looping
// value per movement. Not moved: his limbs, ears and face (the art is one picture), his screen's snow, the trouble scene's smoke.

const PAINT = STAN_COLORS.dark;
/** Ranchers' ascent, as a fraction of its size (the headline's, in StationCard). */
const ASCENT = 0.8;

const along = (
  v: Animated.Value,
  k: { inputRange: number[]; outputRange: number[] | string[] },
) => v.interpolate(k);
const scaled = (k: Keys, by: number): Keys => ({
  inputRange: k.inputRange,
  outputRange: k.outputRange.map((n) => n * by),
});
const degrees = (k: Keys) => ({
  inputRange: k.inputRange,
  outputRange: k.outputRange.map((n) => `${n}deg`),
});

type Transform = NonNullable<
  Animated.WithAnimatedValue<ViewStyle>["transform"]
>;

/** One looping movement: runs `build`'s transforms on the figure for as long as this is mounted. */
function Sway({
  periodMs,
  still,
  origin,
  build,
  children,
}: {
  readonly periodMs: number;
  readonly still: boolean;
  readonly origin: readonly [number, number];
  readonly build: (v: Animated.Value) => Transform;
  readonly children: React.ReactNode;
}) {
  const v = useLoop(periodMs, still);
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { transform: build(v), transformOrigin: [origin[0], origin[1], 0] },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Off the air's Zs: Fire's `addSleepZs`, three of them a third of a loop apart. `u` is pixels per Stan unit. */
function SleepZs({ u, origin, still }: Geometry) {
  return (
    <>
      {Array.from({ length: SLEEP_ZS.count }, (_, i) => (
        <SleepZ
          key={i}
          offset={i / SLEEP_ZS.count}
          u={u}
          origin={origin}
          still={still}
        />
      ))}
    </>
  );
}

function SleepZ({
  offset,
  u,
  origin,
  still,
}: Geometry & { readonly offset: number }) {
  const v = useLoop(SLEEP_ZS.periodMs, still);
  const at = (f: (z: ReturnType<typeof zAt>) => number) =>
    sawKeys((ph) => f(zAt(ph)), offset);
  const size = Z_START.maxSize * u;
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: origin[0] + Z_START.x * u,
        top: origin[1] + Z_START.y * u,
        opacity: along(
          v,
          at((z) => z.alpha),
        ),
        transform: [
          {
            translateX: along(
              v,
              scaled(
                at((z) => z.dx),
                u,
              ),
            ),
          },
          {
            translateY: along(
              v,
              scaled(
                at((z) => z.dy),
                u,
              ),
            ),
          },
          {
            scale: along(
              v,
              scaled(
                at((z) => z.size),
                1 / Z_START.maxSize,
              ),
            ),
          },
        ],
      }}
    >
      <Text
        style={{
          position: "absolute",
          left: 0,
          top: -size * ASCENT,
          color: PAINT.accent,
          fontFamily: STAN_VOICE.fontFamily,
          fontSize: size,
          lineHeight: size,
        }}
      >
        Z
      </Text>
    </Animated.View>
  );
}

/** Trouble's four sparks, pulsing in size and brightness. */
function Sparks({ u, origin, still }: Geometry) {
  return (
    <>
      {SPARKS.map(([x, y, r], i) => (
        <Spark
          key={i}
          at={[origin[0] + x * u, origin[1] + y * u]}
          radius={r * 1.15 * u}
          phase={sparkPhase(i)}
          still={still}
        />
      ))}
    </>
  );
}

function Spark({
  at,
  radius,
  phase,
  still,
}: {
  readonly at: readonly [number, number];
  readonly radius: number;
  readonly phase: number;
  readonly still: boolean;
}) {
  const v = useLoop(SPARK.periodMs, still);
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: at[0] - radius,
        top: at[1] - radius,
        width: radius * 2,
        height: radius * 2,
        opacity: along(v, sineKeys(0.2, 1, phase)),
        // Size .85 to 1.15 of the art's, over the full radius.
        transform: [{ scale: along(v, sineKeys(0.85 / 1.15, 1, phase)) }],
      }}
    >
      <Svg width="100%" height="100%" viewBox="-1 -1 2 2">
        <Path d={starPath(0, 0, 1)} fill={PAINT.accent} />
      </Svg>
    </Animated.View>
  );
}

interface Geometry {
  /** Pixels per Stan unit. */
  readonly u: number;
  /** Stan's origin in the figure's box, in pixels. */
  readonly origin: readonly [number, number];
  readonly still: boolean;
}

/** The moon and the stars behind a sleeper, in stage units scaled by `k` pixels. */
function Sky({ k, still }: { readonly k: number; readonly still: boolean }) {
  const { x, y, r, bite } = MOON;
  return (
    <>
      <Svg
        style={{ position: "absolute", left: (x - r) * k, top: (y - r) * k }}
        width={r * 2 * k}
        height={r * 2 * k}
        viewBox={`${x - r} ${y - r} ${r * 2} ${r * 2}`}
      >
        <Path
          d={`M${x - r} ${y} a${r} ${r} 0 1 0 ${r * 2} 0 a${r} ${r} 0 1 0 ${-r * 2} 0 Z`}
          fill={PAINT.cream}
        />
        {/* The ground is flat Ink, so the bite is cut with Ink, not clipped. */}
        <Path
          d={`M${bite.x - bite.r} ${bite.y} a${bite.r} ${bite.r} 0 1 0 ${bite.r * 2} 0 a${bite.r} ${bite.r} 0 1 0 ${-bite.r * 2} 0 Z`}
          fill={PAINT.ink}
        />
      </Svg>
      {STARS.map(([sx, sy, sr], i) => (
        <Star
          key={i}
          at={[sx * k, sy * k]}
          radius={sr * k}
          i={i}
          still={still}
        />
      ))}
    </>
  );
}

function Star({
  at,
  radius,
  i,
  still,
}: {
  readonly at: readonly [number, number];
  readonly radius: number;
  readonly i: number;
  readonly still: boolean;
}) {
  const v = useLoop(TWINKLE.periodMs, still);
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: at[0] - radius,
        top: at[1] - radius,
        width: radius * 2,
        height: radius * 2,
        opacity: along(v, sineKeys(0.1, 1, twinklePhase(i))),
      }}
    >
      <Svg width="100%" height="100%" viewBox="-1 -1 2 2">
        <Path d={starPath(0, 0, 1)} fill={PAINT.cream} />
      </Svg>
    </Animated.View>
  );
}

/**
 * The scene's Stan: placed where Fire stands him on the slates (stage x 560, 1.72 stage units to each of his, y by scene) and moving as
 * the scene does. `k` is pixels per stage unit. With reduce motion on he holds Fire's still frame (t = 3 s).
 */
export function StanScene({
  scene,
  k,
}: {
  readonly scene: Scene;
  readonly k: number;
}) {
  const still = useReducedMotion();
  const u = SLATE.scale * k;
  const { x, y, width, height } = STAN_VIEW_BOX;
  const origin = [-x * u, -y * u] as const;
  const g: Geometry = { u, origin, still };
  const art = <Stan pose={POSE_OF_SCENE[scene]} width={width * u} />;
  const rest = SCENE_REST[scene];
  return (
    <>
      {scene === "offAir" && <Sky k={k} still={still} />}
      <View
        style={{
          position: "absolute",
          left: SLATE.x * k + x * u,
          top: rest.y * k + y * u,
          width: width * u,
          height: height * u,
          transform: [{ rotate: `${rest.rotDeg}deg` }],
          transformOrigin: [origin[0], origin[1], 0],
        }}
        aria-hidden
      >
        {scene === "standby" && (
          <Sway
            {...sway(STANDBY_BOB.periodMs, g)}
            build={bob(STANDBY_BOB.amp * k)}
          >
            {art}
          </Sway>
        )}
        {scene === "noSignal" && (
          <Sway
            {...sway(NO_SIGNAL_BOB.periodMs, g)}
            build={bob(NO_SIGNAL_BOB.amp * k)}
          >
            {art}
          </Sway>
        )}
        {scene === "offAir" && (
          <Sway
            {...sway(SLEEP.periodMs, g)}
            build={(v) => [
              // Breathing in he is taller and lifted, so he stays on his shadow.
              {
                translateY: along(
                  v,
                  sineKeys(
                    SLEEP.squash * SLEEP.lift * k,
                    -SLEEP.squash * SLEEP.lift * k,
                  ),
                ),
              },
              {
                scaleY: along(v, sineKeys(1 - SLEEP.squash, 1 + SLEEP.squash)),
              },
            ]}
          >
            {art}
            <SleepZs {...g} />
          </Sway>
        )}
        {scene === "trouble" && (
          <Sway
            {...sway(TROUBLE_SHAKE.periodMs, g)}
            build={(v) => [
              {
                translateX: along(
                  v,
                  sineKeys(-TROUBLE_SHAKE.amp * k, TROUBLE_SHAKE.amp * k),
                ),
              },
            ]}
          >
            <Sway
              {...sway(TROUBLE_TURN.periodMs, g)}
              build={(v) => [
                {
                  rotate: along(
                    v,
                    degrees(sineKeys(-TROUBLE_TURN.amp, TROUBLE_TURN.amp)),
                  ),
                },
              ]}
            >
              {art}
              <Sparks {...g} />
            </Sway>
          </Sway>
        )}
      </View>
    </>
  );
}

const sway = (periodMs: number, g: Geometry) => ({
  periodMs,
  still: g.still,
  origin: g.origin,
});

const bob = (amp: number) => (v: Animated.Value) => [
  { translateY: along(v, sineKeys(-amp, amp)) },
];
