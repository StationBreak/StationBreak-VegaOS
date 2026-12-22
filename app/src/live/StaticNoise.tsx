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
import { TILE_COUNT, tileUris } from "./staticNoiseTiles";

// The static shown while the channel changes (Static in the Settings sheet): noise tiles swapped in turn over Fire's ink ground, stretched to
// the screen, at Fire's 0.28 opacity (`Snow.kt` NOISE_OPACITY), swapped every 80 ms (Fire's 4 frames at FRAME_MS). All the tiles are mounted at
// once and only the one in turn is visible, so a swap changes opacity and never waits on an image to load (a swap that mounted a new image could
// show black for a frame). Over the tiles is Fire's vignette (`Snow.kt`: radial, clear at 0.4 of the radius, black at 0.7 alpha at the edge of
// half the diagonal), drawn as a react-native-svg RadialGradient, not yet seen on a device. With reduce motion on the first tile is held and no timer runs (Fire holds frame 0). Not matched: Fire's noise is 480 x 270 with 4
// frames (the tiles here are 48 x 45, so coarser, six of them: a 480 x 270 PNG as a data URI is too heavy for the stick). A tile that cannot be decoded calls `onError`, and the caller shows the stand-by card instead.

/** How many times a second the tile changes (Fire: one frame every 80 ms). */
export const STATIC_SWAPS_PER_SECOND = 12.5;
/** How strongly a tile shows over the ground (Fire `NOISE_OPACITY`). */
export const STATIC_OPACITY = 0.28;
/** Where the vignette starts to darken, as a fraction of its radius, and how dark it is at the edge (Fire `VIGNETTE_START`, `VIGNETTE_STRENGTH`). */
export const VIGNETTE_START = 0.4;
export const VIGNETTE_STRENGTH = 0.7;

export function StaticNoise({ onError }: { readonly onError: () => void }) {
  const [tile, setTile] = useState(0);
  const still = useReducedMotion();
  const shown = still ? 0 : tile;
  useEffect(() => {
    if (still) {
      return undefined;
    }
    const id = setInterval(
      () => setTile((t) => (t + 1) % TILE_COUNT),
      Math.round(1000 / STATIC_SWAPS_PER_SECOND),
    );
    return () => clearInterval(id);
  }, [still]);
  const { width, height } = useWindowDimensions();
  return (
    <View
      style={[styles.fill, styles.ground]}
      pointerEvents="none"
      aria-label="Tuning"
    >
      {tileUris().map((uri, i) => (
        <Image
          key={uri}
          source={{ uri }}
          style={[styles.fill, i === shown ? styles.shown : styles.hidden]}
          resizeMode="stretch"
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
