// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { Animated, Text } from "react-native";
import { SLEEP_ZS, sawKeys, zAt, Z_START, type Keys } from "./stanMotion";
import { STAN_COLORS, STAN_VOICE } from "./stanStyle";
import { useLoop } from "./useLoop";

// The Zs that drift up off a sleeper (Fire `addSleepZs`): the station card's off-air Stan and the host's dozing one.

/** Ranchers' ascent, as a fraction of its size (the headline's, in StationCard). */
const ASCENT = 0.8;

const along = (v: Animated.Value, k: Keys) => v.interpolate(k);
const scaled = (k: Keys, by: number): Keys => ({
  inputRange: k.inputRange,
  outputRange: k.outputRange.map((n) => n * by),
});

export interface Geometry {
  /** Pixels per Stan unit. */
  readonly u: number;
  /** Stan's origin in the figure's box, in pixels. */
  readonly origin: readonly [number, number];
  readonly still: boolean;
}

/** Off the air's Zs: Fire's `addSleepZs`, three of them a third of a loop apart. `u` is pixels per Stan unit. */
export function SleepZs({ u, origin, still }: Geometry) {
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
          color: STAN_COLORS.dark.accent,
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
