// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { View } from "react-native";
import { Text } from "./Text";

// A number band's flag (Fire `BandFlag`, core/ui/BandFlag.kt): a dot in the band's accent, then "TOTS · 1-33" in the teletype. The Channels screen
// and the guide's channel line draw the same one (Fire: 6 dp dot and gap, 10 sp); the words come from `bandFlagText`.

export function BandFlag({
  text,
  accent,
  color,
  s,
  lineHeight,
}: {
  readonly text: string;
  readonly accent: string;
  readonly color: string;
  readonly s: (px: number) => number;
  /** The Channels screen's line (Fire `flagStyle`, 16 sp); the guide leaves it to the font. */
  readonly lineHeight?: number;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <View
        style={{
          width: s(12),
          height: s(12),
          borderRadius: s(6),
          backgroundColor: accent,
          marginRight: s(12),
        }}
      />
      <Text
        numberOfLines={1}
        style={{
          fontSize: s(20),
          lineHeight,
          fontFamily: "SpaceMono-Bold",
          letterSpacing: s(20) * 0.13,
          color,
        }}
      >
        {text}
      </Text>
    </View>
  );
}
