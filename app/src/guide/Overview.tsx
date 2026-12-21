// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useState } from "react";
import { View } from "react-native";
import { Text } from "../layout/Text";

// The programme's overview in the details panel (Fire `Overview`, GuidePanel.kt): it takes the height the lines above it leave, as many whole
// lines as that holds, and ends in an ellipsis on the last; with room for no whole line it is not drawn. The panel clips at its bounds, and a
// line cut through its glyphs reads worse than a shorter text. Measured once per text: it starts at its natural height, the panel shrinks it to
// the room there is, and that height says how many lines.

/** The whole lines `room` holds at `lineHeight`; 0 for none. */
export function wholeLines(room: number, lineHeight: number): number {
  return lineHeight > 0 ? Math.max(0, Math.floor(room / lineHeight)) : 0;
}

export function Overview({
  text,
  fontSize,
  lineHeight,
  color,
}: {
  readonly text: string;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly color: string;
}) {
  const [lines, setLines] = useState<number | null>(null);
  if (lines === 0) return null;
  return (
    <View
      style={{ flexShrink: 1, minHeight: 0, overflow: "hidden" }}
      onLayout={
        lines === null
          ? (e) => setLines(wholeLines(e.nativeEvent.layout.height, lineHeight))
          : undefined
      }
      testID="guide-overview"
    >
      <Text
        style={{ fontSize, lineHeight, color }}
        numberOfLines={lines ?? undefined}
      >
        {text}
      </Text>
    </View>
  );
}
