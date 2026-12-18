import React, { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { STAN_COLORS } from "../stan/stanStyle";
import { TILE_COUNT, tileUris } from "./staticNoiseTiles";

// The static shown while the channel changes (Static in the Settings sheet): noise tiles swapped in turn over Fire's ink ground, stretched to
// the screen, at Fire's 0.28 opacity (`Snow.kt` NOISE_OPACITY), swapped every 80 ms (Fire's 4 frames at FRAME_MS). All the tiles are mounted at
// once and only the one in turn is visible, so a swap changes opacity and never waits on an image to load (a swap that mounted a new image could
// show black for a frame). Not matched: Fire's noise is 480 x 270 with 4 frames and has a dark vignette over it (the tiles here are 48 x 45, so
// coarser, six of them, and no vignette: a 480 x 270 PNG as a data URI is too heavy for the stick, and the vignette needs SVG gradients not yet
// checked on device). A tile that cannot be decoded calls `onError`, and the caller shows the stand-by card instead.

/** How many times a second the tile changes (Fire: one frame every 80 ms). */
export const STATIC_SWAPS_PER_SECOND = 12.5;
/** How strongly a tile shows over the ground (Fire `NOISE_OPACITY`). */
export const STATIC_OPACITY = 0.28;

export function StaticNoise({ onError }: { readonly onError: () => void }) {
  const [tile, setTile] = useState(0);
  useEffect(() => {
    const id = setInterval(
      () => setTile((t) => (t + 1) % TILE_COUNT),
      Math.round(1000 / STATIC_SWAPS_PER_SECOND),
    );
    return () => clearInterval(id);
  }, []);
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
          style={[styles.fill, i === tile ? styles.shown : styles.hidden]}
          resizeMode="stretch"
          onError={onError}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: StyleSheet.absoluteFillObject,
  ground: { backgroundColor: STAN_COLORS.dark.ink },
  shown: { opacity: STATIC_OPACITY },
  hidden: { opacity: 0 },
});
