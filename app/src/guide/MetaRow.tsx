// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { View } from "react-native";
import { Text } from "../layout/Text";

// The panel's meta row (Fire `MetaRow`, GuidePanel.kt): "NOW" as accent text in the teletype (Space Mono Bold, tracked 0.13 em, capitals) when the
// programme is on, then the meta line. There is no chip: the one orange slab on screen is the focused cell.

/** The teletype's letter-spacing, in em (Fire `TELETYPE_TRACKING`). */
export const TELETYPE_TRACKING = 0.13;

export function MetaRow({
  now,
  nowWord,
  meta,
  s,
  accent,
  color,
}: {
  readonly now: boolean;
  /** The word for "on now" as Fire words it ("Now"); drawn in capitals. */
  readonly nowWord: string;
  readonly meta: string | null;
  readonly s: (px: number) => number;
  readonly accent: string;
  readonly color: string;
}) {
  const size = s(23);
  return (
    <View
      style={{ flexDirection: "row", alignItems: "center", columnGap: s(18) }}
    >
      {now && (
        <Text
          testID="panel-now"
          numberOfLines={1}
          style={{
            fontFamily: "SpaceMono-Bold",
            fontSize: size,
            lineHeight: size,
            letterSpacing: size * TELETYPE_TRACKING,
            color: accent,
          }}
        >
          {nowWord.toUpperCase()}
        </Text>
      )}
      {meta !== null && (
        <Text
          testID="panel-meta"
          style={{ flexShrink: 1, fontSize: s(32), color }}
        >
          {meta}
        </Text>
      )}
    </View>
  );
}
