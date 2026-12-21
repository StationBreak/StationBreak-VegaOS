// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { G, Path, Rect, Svg } from "@amazon-devices/react-native-svg";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { STAN_COLORS } from "./stanStyle";

// Stan's head on a rounded square, the app icon's art (Fire `stan_icon_ink.xml` and `stan_icon_paper.xml`, from the brand's 512 x 512 SVG). On the
// Light theme ink and cream trade places, which is what `STAN_COLORS` already does. Decoration only.

/** A circle as a path, as the Fire drawable writes its dots. */
const dot = (cx: number, cy: number, r: number): string =>
  `M${cx - r},${cy}A${r},${r} 0 1 1 ${cx + r},${cy}A${r},${r} 0 1 1 ${cx - r},${cy}Z`;

const BODY =
  "M-84,-90H84A36,36 0 0 1 120,-54V54A36,36 0 0 1 84,90H-84A36,36 0 0 1 -120,54V-54A36,36 0 0 1 -84,-90Z";
const SCREEN =
  "M-70,-70H14A30,30 0 0 1 44,-40V36A30,30 0 0 1 14,66H-70A30,30 0 0 1 -100,36V-40A30,30 0 0 1 -70,-70Z";

export function StanIcon({ size }: { readonly size: number }) {
  const { theme } = useGuideTheme();
  const { ink, cream, accent } = STAN_COLORS[theme];
  const line = (d: string, color: string, width: number) => (
    <Path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512">
      <Rect x={0} y={0} width={512} height={512} rx={110} fill={ink} />
      <G transform="translate(256 318) scale(1.34)">
        {line("M-6,-96L-62,-178", cream, 9)}
        {line("M6,-96L58,-186", cream, 9)}
        <Path d={dot(-62, -178, 9)} fill={accent} />
        <Path d={dot(58, -186, 9)} fill={accent} />
        <Path d="M-22,-88A22,22 0 0 1 22,-88Z" fill={cream} />
        <Path d={BODY} fill={cream} />
        <Path d={SCREEN} fill={ink} />
        <Path d={dot(82, -42, 13)} fill={accent} />
        <Path d={dot(82, -4, 13)} fill={ink} />
        {line("M68,34L96,34", ink, 5)}
        {line("M68,46L96,46", ink, 5)}
        {line("M68,58L96,58", ink, 5)}
        {line("M-72,-8Q-58,-28 -44,-8", cream, 7)}
        {line("M-12,-8Q2,-28 16,-8", cream, 7)}
        {line("M-52,18Q-28,44 -4,18", cream, 7)}
        <Path d={dot(-86, 12, 9)} fill={accent} />
        <Path d={dot(30, 12, 9)} fill={accent} />
      </G>
    </Svg>
  );
}
