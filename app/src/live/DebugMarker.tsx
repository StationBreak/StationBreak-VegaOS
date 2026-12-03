import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

// Debug builds only (LiveScreen draws it only then): a small text in the corner of the picture with the decoded video frames, the playhead
// the ms since the last flip key (`k`, -1 before any) and a count that moves ten times a second, so a screenshot says how long after the key it
// was taken to about a tenth of a second. A screenshot of a black picture then shows whether the UI plane is alive (the count is moving)
// while the video plane is black (content, surface, decoder), or both are black (display, idle, the app). It takes no focus, no keys and no
// touches. To remove it: delete this file and its one `<DebugMarker />` line in LiveScreen.tsx.

export interface MarkerSnapshot {
  readonly frames: number;
  readonly positionMs: number;
}

/** How often the marker redraws, in ms (the resolution of `k`). */
const MARKER_MS = 100;

export function DebugMarker(props: {
  /** The player's decoded frames and position now, or null when there is no player. */
  read: () => MarkerSnapshot | null;
  /**
   * The ms since the last flip key went down, or -1 when none has. `k` counts from the last flip key-down, auto-repeats included, so for a
   * held key it undercounts the time since the first press; one press per flip reads right. `k` is not reset: after a block-end retune, a
   * guide open or a Menu press it keeps counting from the last flip key, so it is only meaningful for a picture a flip caused.
   */
  keyAgeMs: () => number;
}): React.JSX.Element {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setCount((n) => n + 1), MARKER_MS);
    return () => clearInterval(timer);
  }, []);
  let snapshot: MarkerSnapshot | null = null;
  try {
    snapshot = props.read();
  } catch {
    // A marker reads for display only; whatever it throws is not the screen's concern.
  }
  let keyAge = -1;
  try {
    keyAge = Math.round(props.keyAgeMs());
  } catch {
    // Display only, as above.
  }
  if (!Number.isFinite(keyAge)) keyAge = -1;
  const frames = snapshot === null ? -1 : snapshot.frames;
  const position =
    snapshot === null || snapshot.positionMs < 0
      ? -1
      : Math.round(snapshot.positionMs / 100) / 10;
  return (
    <View style={styles.box} pointerEvents="none">
      <Text
        style={styles.text}
      >{`fr=${frames} pos=${position} k=${keyAge} n=${count}`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    position: "absolute",
    top: 8,
    left: 8,
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  text: { color: "#FFFF00", fontSize: 14 },
});
