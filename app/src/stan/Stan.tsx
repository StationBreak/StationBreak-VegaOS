// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import {
  Circle,
  Ellipse,
  Path,
  Rect,
  Svg,
  Text,
} from "@amazon-devices/react-native-svg";
import { useGuideTheme } from "../layout/GuideThemeContext";
import {
  STAN_POSES,
  STAN_VIEW_BOX,
  type StanPart,
  type StanPose,
} from "./stanArt";
import { STAN_COLORS, STAN_VOICE } from "./stanStyle";

// Stan, still, in one of the Fire app's poses (stanArt.ts). Decoration only: no semantics, nothing focusable.

export interface StanProps {
  readonly pose: StanPose;
  /** Drawn this wide; the height keeps the art's proportions. */
  readonly width: number;
}

const stroked = { strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const Stan = ({ pose, width }: StanProps) => {
  const { theme } = useGuideTheme();
  const paint = STAN_COLORS[theme];
  const { x, y, width: vw, height: vh } = STAN_VIEW_BOX;
  const part = (p: StanPart, i: number) => {
    switch (p.kind) {
      case "stroke":
        return (
          <Path
            key={i}
            d={p.d}
            fill="none"
            stroke={paint[p.color]}
            strokeWidth={p.width}
            {...stroked}
          />
        );
      case "shape":
        return <Path key={i} d={p.d} fill={paint[p.color]} />;
      case "disc":
        return (
          <Circle key={i} cx={p.cx} cy={p.cy} r={p.r} fill={paint[p.color]} />
        );
      case "oval":
        return (
          <Ellipse
            key={i}
            cx={p.cx}
            cy={p.cy}
            rx={p.rx}
            ry={p.ry}
            fill={paint[p.color]}
          />
        );
      case "box":
        return (
          <Rect
            key={i}
            x={p.x}
            y={p.y}
            width={p.w}
            height={p.h}
            rx={p.rx}
            fill={paint[p.color]}
          />
        );
      case "glyph":
        return (
          <Text
            key={i}
            x={p.x}
            y={p.y}
            fontSize={p.size}
            fontFamily={STAN_VOICE.fontFamily}
            textAnchor={p.anchor}
            fill={paint[p.color]}
          >
            {p.text}
          </Text>
        );
    }
  };
  return (
    <Svg
      width={width}
      height={(width * vh) / vw}
      viewBox={`${x} ${y} ${vw} ${vh}`}
    >
      {STAN_POSES[pose].map(part)}
    </Svg>
  );
};
