// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { View } from "react-native";
import { Text } from "./Text";

// A number band's flag (Fire `BandFlag`, core/ui/BandFlag.kt): a dot in the band's accent, then "TOTS · 1-33" in the teletype. The Channels screen
// and the guide's channel line draw the same one; the words come from `bandFlagText`.

export function BandFlag({
  text,
  accent,
  color,
  s,
}: {
  readonly text: string;
  readonly accent: string;
  readonly color: string;
  readonly s: (px: number) => number;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <View
        style={{
          width: s(14),
          height: s(14),
          borderRadius: s(7),
          backgroundColor: accent,
          marginRight: s(14),
        }}
      />
      <Text
        numberOfLines={1}
        style={{
          fontSize: s(24),
          fontFamily: "SpaceMono-Bold",
          letterSpacing: s(24) * 0.13,
          color,
        }}
      >
        {text}
      </Text>
    </View>
  );
}
