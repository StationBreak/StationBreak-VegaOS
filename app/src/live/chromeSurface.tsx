// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { StyleSheet, View } from "react-native";
import {
  Defs,
  LinearGradient,
  Rect,
  Stop,
  Svg,
} from "@amazon-devices/react-native-svg";
import { withAlpha } from "../layout/guideTheme";
import { JADE_RIM, SET_COLORS, SET_RADIUS } from "../layout/setTheme";

// Live TV's chrome in The set (Fire `BannerTheme.kt` `chromeSurface` and core/ui SetRow.kt `jadeRim` at cf592f27, SPEC 4.5): what it
// draws over the picture always uses the night tokens. `s` scales design pixels (two to the dp) to the screen.

/** Fire's `ChromeRim`, in design pixels (1.25 dp). */
const RIM = 2.5;

/** The ground: `panel` at 92% with an 11 dp radius. Put `<ChromeRim />` inside it. */
export function chromeSurface(
  s: (px: number) => number,
  fill: string = SET_COLORS.dark.panel,
  alpha = 0.92,
) {
  return {
    borderRadius: s(SET_RADIUS.banner * 2),
    overflow: "hidden",
    backgroundColor: withAlpha(fill, alpha),
  } as const;
}

/** The jadeite rim just inside the ground's edge, over its content's ground and under no key. */
export function ChromeRim({ s }: { readonly s: (px: number) => number }) {
  const radius = s(SET_RADIUS.banner * 2);
  return (
    <View
      testID="chrome-rim"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="chromeRim" x1="0" y1="0" x2="1" y2="1">
            {JADE_RIM.stops.map((stop) => (
              <Stop
                key={stop.offset}
                offset={stop.offset}
                stopColor={stop.color}
              />
            ))}
          </LinearGradient>
        </Defs>
        {/* A stroke is centred on its line and the Svg clips at the edge: twice the width leaves the rim's width inside. */}
        <Rect
          width="100%"
          height="100%"
          rx={radius}
          fill="none"
          stroke="url(#chromeRim)"
          strokeWidth={2 * Math.max(1, s(RIM))}
        />
      </Svg>
    </View>
  );
}
