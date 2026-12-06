import React, { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { TILE_COUNT, tileUris } from "./staticNoise";

// The static shown while the channel changes (Static in the Settings sheet): six noise tiles swapped in turn over a black ground, stretched to
// the screen. The Fire app swaps its tiles 14 times a second; this does 12, so it never flashes faster than Fire's. It draws nothing else (no
// rolling bar), and is one small image that changes, so it costs a few draws a second.

/** How many times a second the tile changes (Fire: 14). */
export const STATIC_SWAPS_PER_SECOND = 12;

export function StaticNoise() {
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
      <Image
        source={{ uri: tileUris()[tile] }}
        style={styles.fill}
        resizeMode="stretch"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFillObject, backgroundColor: "#000000" },
});
