import React, { useEffect, useState } from "react";
import { Image, StyleSheet, View, useWindowDimensions } from "react-native";
import {
  Defs,
  Rect,
  RadialGradient,
  Stop,
  Svg,
} from "@amazon-devices/react-native-svg";
import { STAN_COLORS } from "../stan/stanStyle";
import { useReducedMotion } from "../stan/useLoop";

// The static shown while the channel changes (Static in the Settings sheet): Fire's four 480 x 270 noise frames (`Snow.kt`; bundled PNGs made by
// `scripts/gen-snow.js`) swapped every 80 ms over Fire's ink ground, stretched to the screen at Fire's 0.28 opacity (NOISE_OPACITY). All four are
// mounted at once and only the one in turn is visible, so a swap changes opacity and never waits on an image to load (a swap that mounted a new
// image could show black for a frame). Over them is Fire's vignette (radial, clear at 0.4 of the radius, black at 0.7 alpha at the edge of half the
// diagonal), drawn as a react-native-svg RadialGradient, not yet seen on a device. With reduce motion on the first frame is held and no timer runs
// (Fire holds frame 0). Not matched: Fire scales with no smoothing and RN's Image has no such switch, so the grain may be softer. A frame that
// cannot be decoded calls `onError`, and the caller shows the stand-by card instead.

const FRAMES = [
  require("./assets/snow0.png"),
  require("./assets/snow1.png"),
  require("./assets/snow2.png"),
  require("./assets/snow3.png"),
];

/** How many times a second the frame changes (Fire: one frame every 80 ms). */
export const STATIC_SWAPS_PER_SECOND = 12.5;
/** How strongly a frame shows over the ground (Fire `NOISE_OPACITY`). */
export const STATIC_OPACITY = 0.28;
/** Where the vignette starts to darken, as a fraction of its radius, and how dark it is at the edge (Fire `VIGNETTE_START`, `VIGNETTE_STRENGTH`). */
export const VIGNETTE_START = 0.4;
export const VIGNETTE_STRENGTH = 0.7;

export function StaticNoise({
  onError,
  size,
}: {
  readonly onError: () => void;
  /** The box it fills, when that is not the whole screen (the guide's corner). */
  readonly size?: { readonly width: number; readonly height: number };
}) {
  const [frame, setFrame] = useState(0);
  const still = useReducedMotion();
  const shown = still ? 0 : frame;
  useEffect(() => {
    if (still) {
      return undefined;
    }
    const id = setInterval(
      () => setFrame((t) => (t + 1) % FRAMES.length),
      Math.round(1000 / STATIC_SWAPS_PER_SECOND),
    );
    return () => clearInterval(id);
  }, [still]);
  const screen = useWindowDimensions();
  const { width, height } = size ?? screen;
  return (
    <View
      style={[styles.fill, styles.ground]}
      pointerEvents="none"
      aria-label="Tuning"
    >
      {FRAMES.map((source, i) => (
        <Image
          key={i}
          source={source}
          style={[styles.fill, i === shown ? styles.shown : styles.hidden]}
          resizeMode="stretch"
          fadeDuration={0}
          onError={onError}
        />
      ))}
      <Svg style={styles.fill} width={width} height={height}>
        <Defs>
          <RadialGradient
            id="vignette"
            cx={width / 2}
            cy={height / 2}
            r={Math.hypot(width, height) / 2}
            gradientUnits="userSpaceOnUse"
          >
            <Stop offset={VIGNETTE_START} stopColor="black" stopOpacity={0} />
            <Stop
              offset={1}
              stopColor="black"
              stopOpacity={VIGNETTE_STRENGTH}
            />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={height} fill="url(#vignette)" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: StyleSheet.absoluteFillObject,
  ground: { backgroundColor: STAN_COLORS.dark.ink },
  shown: { opacity: STATIC_OPACITY },
  hidden: { opacity: 0 },
});
