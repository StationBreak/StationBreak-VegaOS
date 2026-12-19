// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useMemo } from "react";
import { Image, StyleSheet, View } from "react-native";
import {
  Defs,
  RadialGradient,
  Rect,
  Stop,
  Svg,
} from "@amazon-devices/react-native-svg";
import { DOT, dotTileUri } from "./groundDots";
import { STAN_GROUND } from "./stanStyle";

// The ground Stan stands on (Fire `StanGround`, `drawGround`): a radial lift over the 1920 x 1080 stage and the halftone dots over it. `Left` lifts
// toward the left (copy beside Stan), `Centre` toward the middle. The study's gradients are objectBoundingBox ones, so on the stage they are ellipses
// 0.8 of its width across and 0.8 of its height down, which is what an SVG radial gradient in bounding-box units is. Outside the stage, and at the
// lift's far edge, is the ground's edge colour. Not seen on a device: Vega's Image repeating the dot tile (the halftone is 4.5% of cream, and a
// ground without it is still Fire's lift).

export type StanGroundKind = "left" | "centre";

const LIFT: Readonly<Record<StanGroundKind, readonly [number, number]>> = {
  left: [0.32, 0.5],
  centre: [0.5, 0.42],
};
const STAGE = { width: 1920, height: 1080 } as const;
/** Fire draws the dots in a rectangle turned 30 degrees about the stage's corner: this one covers the stage's corners turned back (`drawGround`). */
const DOTS = { top: -960, width: 2204, height: 1896, turn: 30 } as const;

/** `k` is pixels per stage unit. */
export function StanGround({
  kind,
  k,
}: {
  readonly kind: StanGroundKind;
  readonly k: number;
}) {
  const [cx, cy] = LIFT[kind];
  const tile = Math.max(1, Math.round(DOT.tile * k));
  const uri = useMemo(() => dotTileUri(tile, STAN_GROUND.dots), [tile]);
  return (
    <View style={styles.ground} pointerEvents="none" aria-hidden>
      <Svg
        width={STAGE.width * k}
        height={STAGE.height * k}
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
      >
        <Defs>
          <RadialGradient id="lift" cx={cx} cy={cy} r={0.8}>
            <Stop offset={0} stopColor={STAN_GROUND.lift} />
            <Stop offset={1} stopColor={STAN_GROUND.edge} />
          </RadialGradient>
        </Defs>
        <Rect width={1} height={1} fill="url(#lift)" />
      </Svg>
      <View
        style={{
          position: "absolute",
          left: 0,
          top: DOTS.top * k,
          width: DOTS.width * k,
          height: DOTS.height * k,
          transform: [{ rotate: `${DOTS.turn}deg` }],
          transformOrigin: [0, -DOTS.top * k, 0],
        }}
      >
        <Image
          source={{ uri }}
          resizeMode="repeat"
          style={StyleSheet.absoluteFill}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ground: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: STAN_GROUND.edge,
    overflow: "hidden",
  },
});
