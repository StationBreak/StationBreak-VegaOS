// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { View } from "react-native";

/**
 * The strips' opacities, from the window's edge inwards (Vega has no gradient primitive in this app). Each strip is the colour of what
 * is under the text at this opacity, so the text fades out into it.
 */
export const FADE_OPACITIES: readonly number[] = Object.freeze([
  0.92, 0.75, 0.57, 0.4, 0.24, 0.1,
]);

/** A fade over the top or bottom of a clipped window (the parent): the cue that there is more that way. Decorative. */
export function EdgeFade({
  edge,
  color,
  stripHeight,
  id,
}: {
  readonly edge: "top" | "bottom";
  readonly color: string;
  readonly stripHeight: number;
  /** The testID of the fade's view. */
  readonly id: string;
}) {
  return (
    <View
      testID={id}
      pointerEvents="none"
      aria-hidden={true}
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", left: 0, right: 0, [edge]: 0 }}
    >
      {(edge === "top" ? FADE_OPACITIES : [...FADE_OPACITIES].reverse()).map(
        (opacity) => (
          <View
            key={opacity}
            style={{ height: stripHeight, backgroundColor: color, opacity }}
          />
        ),
      )}
    </View>
  );
}
