// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The set's wordmarks (Fire wordmark_horizontal_on_{ink,cream}_s4b and wordmark_stacked_on_{ink,cream} at cf592f27): outlined, so no
// font has to load. The light appearance swaps the cream and the ink. Nothing draws one yet.
import React from "react";
import { useWindowDimensions } from "react-native";
import { Circle, G, Path, Rect, Svg } from "@amazon-devices/react-native-svg";
import { scaleFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { StanBezel } from "./StanBezel";
import {
  HORIZONTAL_LETTERS,
  STACKED_BREAK,
  STACKED_STATION,
} from "./wordmarkArt";

const CREAM = "#F3EEE3";
const INK = "#1C1B19";
const ORANGE = "#E8642C";

const round = { strokeLinecap: "round", strokeLinejoin: "round" } as const;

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
      <StanBezel size="bold" />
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
