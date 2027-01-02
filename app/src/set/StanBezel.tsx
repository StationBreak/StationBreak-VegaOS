// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The jade bezel round Stan's face screen (Fire core/ui stan/StanBezel.kt at cf592f27, SPEC 3.10; the S4a and S4b SVGs), as an SVG
// group in Stan's own units (stanArt.ts). It belongs between the cream cabinet and the ink screen, so eyes, mouth and every move stay
// on top of it; it cannot be laid over a whole Stan, which would cover his cap and arms.
import React from "react";
import {
  ClipPath,
  Defs,
  G,
  LinearGradient,
  Path,
  Stop,
} from "@amazon-devices/react-native-svg";

/** Stan's drawn height in his own units, ear tips to feet: the figure the size rule is about. */
export const STAN_FIGURE_HEIGHT = 360;

export type StanBezelSize = "thin" | "bold";

/** S4a for a Stan drawn 180 dp tall or more, S4b when he is shorter. */
export const stanBezelFor = (heightDp: number): StanBezelSize =>
  heightDp >= 180 ? "thin" : "bold";

const BEZELS = {
  thin: {
    edge: "M-70-77H14A37 37 0 0 1 51-40V38A37 37 0 0 1 14 75H-70A37 37 0 0 1-107 38V-40A37 37 0 0 1-70-77Z",
    rim: "M-70-75.2H14A35.2 35.2 0 0 1 49.2-40V38A35.2 35.2 0 0 1 14 73.2H-70A35.2 35.2 0 0 1-105.2 38V-40A35.2 35.2 0 0 1-70-75.2Z",
    rimWidth: 2,
    topLeft: "M-112-82H56L-112 80Z",
    bottomRight: "M56-82V80H-112Z",
  },
  bold: {
    edge: "M-70-81H14A41 41 0 0 1 55-40V39A41 41 0 0 1 14 80H-70A41 41 0 0 1-111 39V-40A41 41 0 0 1-70-81Z",
    rim: "M-70-78.7H14A38.7 38.7 0 0 1 52.7-40V39A38.7 38.7 0 0 1 14 77.7H-70A38.7 38.7 0 0 1-108.7 39V-40A38.7 38.7 0 0 1-70-78.7Z",
    rimWidth: 3.1,
    topLeft: "M-116-86H60L-116 85Z",
    bottomRight: "M60-86V85H-116Z",
  },
} as const;

const GROOVE =
  "M-70-70.9H14A30.9 30.9 0 0 1 44.9-40V36A30.9 30.9 0 0 1 14 66.9H-70A30.9 30.9 0 0 1-100.9 36V-40A30.9 30.9 0 0 1-70-70.9Z";

export function StanBezel({ size }: { readonly size: StanBezelSize }) {
  const b = BEZELS[size];
  const id = `stanBezel-${size}`;
  return (
    <G>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0.8" y2="1">
          <Stop offset="0" stopColor="#8DF3D8" />
          <Stop offset="0.42" stopColor="#2BB592" />
          <Stop offset="1" stopColor="#17876B" />
        </LinearGradient>
        <ClipPath id={`${id}-topLeft`}>
          <Path d={b.topLeft} />
        </ClipPath>
        <ClipPath id={`${id}-bottomRight`}>
          <Path d={b.bottomRight} />
        </ClipPath>
      </Defs>
      <Path d={b.edge} fill={`url(#${id})`} />
      <Path
        d={b.rim}
        fill="none"
        stroke="#C9FBEA"
        strokeOpacity={0.75}
        strokeWidth={b.rimWidth}
        clipPath={`url(#${id}-topLeft)`}
      />
      <Path
        d={b.rim}
        fill="none"
        stroke="#0C5040"
        strokeOpacity={0.55}
        strokeWidth={b.rimWidth}
        clipPath={`url(#${id}-bottomRight)`}
      />
      <Path
        d={GROOVE}
        fill="none"
        stroke="#073128"
        strokeOpacity={0.7}
        strokeWidth={1.8}
      />
      <Path
        d={b.edge}
        fill="none"
        stroke="#0C5040"
        strokeOpacity={0.85}
        strokeWidth={2.2}
      />
    </G>
  );
}
