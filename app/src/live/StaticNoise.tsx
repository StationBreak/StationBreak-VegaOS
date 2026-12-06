import React, { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { TILE_COUNT, tileUris } from "./staticNoiseTiles";

// The static shown while the channel changes (Static in the Settings sheet): six noise tiles swapped in turn over a black ground, stretched to
// the screen. All six are mounted at once and only the one in turn is visible, so a swap changes opacity and never waits on an image to load
// (a swap that mounted a new image could show black for a frame). The Fire app swaps its tiles 14 times a second; this does 12, so it never
// flashes faster than Fire's. It draws nothing else (no rolling bar). A tile that cannot be decoded calls `onError`, and the caller shows the
// stand-by card instead.

/** How many times a second the tile changes (Fire: 14). */
export const STATIC_SWAPS_PER_SECOND = 12;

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
    <View style={styles.fill} pointerEvents="none" aria-label="Tuning">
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
  fill: { ...StyleSheet.absoluteFillObject, backgroundColor: "#000000" },
  shown: { opacity: 1 },
  hidden: { opacity: 0 },
});
