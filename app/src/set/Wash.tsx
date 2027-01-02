// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet } from "react-native";
import {
  Defs,
  LinearGradient,
  Rect,
  Stop,
  Svg,
} from "@amazon-devices/react-native-svg";

/** A rounded rectangle of a gradient, filling its parent. */
export function Wash({
  id,
  stops,
  diagonal = false,
  radius = 0,
}: {
  readonly id: string;
  readonly stops: readonly { offset: number; color: string }[];
  readonly diagonal?: boolean;
  readonly radius?: number;
}) {
  return (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2={diagonal ? "1" : "0"} y2="1">
          {stops.map((s) => (
            <Stop key={s.offset} offset={s.offset} stopColor={s.color} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" rx={radius} fill={`url(#${id})`} />
    </Svg>
  );
}
