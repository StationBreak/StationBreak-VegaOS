// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The set's wordmarks (Fire wordmark_horizontal_on_{ink,cream}_s4b and wordmark_stacked_on_{ink,cream} at cf592f27): outlined, so no
// font has to load. The light appearance swaps the cream and the ink. Nothing draws one yet.
import React from "react";
import { useWindowDimensions } from "react-native";
import {
  Circle,
  ClipPath,
  Defs,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Svg,
} from "@amazon-devices/react-native-svg";
import { scaleFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import {
  HORIZONTAL_LETTERS,
  STACKED_BREAK,
  STACKED_STATION,
} from "./wordmarkArt";

const CREAM = "#F3EEE3";
const INK = "#1C1B19";
const ORANGE = "#E8642C";

const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** The jade bezel's outer edge, and its light and shade rim, in Stan's units. */
const EDGE =
  "M-70-81H14A41 41 0 0 1 55-40V39A41 41 0 0 1 14 80H-70A41 41 0 0 1-111 39V-40A41 41 0 0 1-70-81Z";
const RIM =
  "M-70-78.7H14A38.7 38.7 0 0 1 52.7-40V39A38.7 38.7 0 0 1 14 77.7H-70A38.7 38.7 0 0 1-108.7 39V-40A38.7 38.7 0 0 1-70-78.7Z";
const GROOVE =
  "M-70-70.9H14A30.9 30.9 0 0 1 44.9-40V36A30.9 30.9 0 0 1 14 66.9H-70A30.9 30.9 0 0 1-100.9 36V-40A30.9 30.9 0 0 1-70-70.9Z";

/** Stan, content, with the bold bezel: the mark's picture. `body` is his cabinet, `screen` his face's ground. */
function Mascot({ body, screen }: { body: string; screen: string }) {
  const line = (d: string, color: string, width: number) => (
    <Path d={d} fill="none" stroke={color} strokeWidth={width} {...round} />
  );
  return (
    <G transform="translate(100 150) scale(0.56)">
      {line("M-6-96L-62-178", body, 9)}
      {line("M6-96L58-186", body, 9)}
      <Circle cx={-62} cy={-178} r={9} fill={ORANGE} />
      <Circle cx={58} cy={-186} r={9} fill={ORANGE} />
      <Path d="M-22-88A22 22 0 0 1 22-88Z" fill={body} />
      <Rect x={-120} y={-90} width={240} height={180} rx={36} fill={body} />
      <Defs>
        <LinearGradient id="setBezel" x1="0" y1="0" x2="0.8" y2="1">
          <Stop offset="0" stopColor="#8DF3D8" />
          <Stop offset="0.42" stopColor="#2BB592" />
          <Stop offset="1" stopColor="#17876B" />
        </LinearGradient>
        <ClipPath id="setBezelTopLeft">
          <Path d="M-116-86H60L-116 85Z" />
        </ClipPath>
        <ClipPath id="setBezelBottomRight">
          <Path d="M60-86V85H-116Z" />
        </ClipPath>
      </Defs>
      <Path d={EDGE} fill="url(#setBezel)" />
      <Path
        d={RIM}
        fill="none"
        stroke="#C9FBEA"
        strokeOpacity={0.75}
        strokeWidth={3.1}
        clipPath="url(#setBezelTopLeft)"
      />
      <Path
        d={RIM}
        fill="none"
        stroke="#0C5040"
        strokeOpacity={0.55}
        strokeWidth={3.1}
        clipPath="url(#setBezelBottomRight)"
      />
      <Path
        d={GROOVE}
        fill="none"
        stroke="#073128"
        strokeOpacity={0.7}
        strokeWidth={1.8}
      />
      <Path
        d={EDGE}
        fill="none"
        stroke="#0C5040"
        strokeOpacity={0.85}
        strokeWidth={2.2}
      />
      <Rect x={-100} y={-70} width={144} height={136} rx={30} fill={screen} />
      <Circle cx={82} cy={-42} r={13} fill={ORANGE} />
      <Circle cx={82} cy={-4} r={13} fill={screen} />
      {line("M68 34L96 34", screen, 5)}
      {line("M68 46L96 46", screen, 5)}
      {line("M68 58L96 58", screen, 5)}
      {line("M-72-8Q-58-28-44-8", body, 7)}
      {line("M-12-8Q2-28 16-8", body, 7)}
      {line("M-52 18Q-28 44-4 18", body, 7)}
      <Circle cx={-86} cy={12} r={9} fill={ORANGE} />
      <Circle cx={30} cy={12} r={9} fill={ORANGE} />
    </G>
  );
}

const BOXES = {
  horizontal: { width: 900, height: 230 },
  stacked: { width: 560, height: 330 },
} as const;

/** The wordmark `height` design pixels tall (the sign-off row's is 60, the stacked mark's on a splash 160). */
export function SetWordmark({
  layout,
  height,
}: {
  readonly layout: keyof typeof BOXES;
  readonly height: number;
}) {
  const { theme } = useGuideTheme();
  const { width } = useWindowDimensions();
  const [text, screen] = theme === "dark" ? [CREAM, INK] : [INK, CREAM];
  const box = BOXES[layout];
  const drawn = scaleFor(width)(height);
  return (
    <Svg
      width={(drawn * box.width) / box.height}
      height={drawn}
      viewBox={`0 0 ${box.width} ${box.height}`}
    >
      {layout === "horizontal" ? (
        <>
          <Mascot body={text} screen={screen} />
          <Path d={HORIZONTAL_LETTERS} fill={text} />
        </>
      ) : (
        <>
          <Path d={STACKED_STATION} fill={text} />
          <Path d={STACKED_BREAK} fill={ORANGE} />
        </>
      )}
    </Svg>
  );
}
