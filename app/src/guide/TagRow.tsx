// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useState } from "react";
import { View } from "react-native";
import { Text } from "../layout/Text";
import { setFontFor, SET_TABULAR } from "../layout/setType";
import { tagsThatFit, tagText, type PanelTag } from "./panelTags";

// One row of outlined tags in the details panel (Fire `TagRow`, PanelTagRow.kt): as many as fit the width, in order, the rest left out whole.
// Flat: no fills, no icons. Each is its own node, so a screen reader reads the facts one by one. A tag's width is known only once it is laid
// out, so each is measured at its natural width out of sight, and the row then draws the ones that fit.

export function TagRow({
  tags,
  s,
  color,
  quiet,
  stroke,
}: {
  readonly tags: readonly PanelTag[];
  readonly s: (px: number) => number;
  readonly color: string;
  readonly quiet: string;
  readonly stroke: string;
}) {
  const [room, setRoom] = useState<number | null>(null);
  const [widths, setWidths] = useState<Record<string, number>>({});
  if (tags.length === 0) return null;
  const gap = s(10);
  const measured = tags.every((t) => widths[tagText(t)] !== undefined);
  const count =
    room !== null && measured
      ? tagsThatFit(
          tags.map((t) => widths[tagText(t)]),
          gap,
          room,
        )
      : tags.length;
  // Fire's sizes at 2 px to the dp. React Native adds the border to the padding, where Fire draws it inside, so the padding is 2 px less.
  const tagView = (tag: PanelTag) => (
    <View
      style={{
        flexShrink: 0,
        minHeight: s(28),
        justifyContent: "center",
        borderWidth: s(2),
        borderColor: stroke,
        borderRadius: s(4),
        paddingHorizontal: s(6),
        paddingVertical: s(2),
      }}
    >
      <Text
        numberOfLines={1}
        style={{
          fontSize: s(20),
          fontFamily: setFontFor("PlusJakartaSans", "600"),
          ...SET_TABULAR,
          color,
        }}
      >
        {tag.kind === "score" && (
          <Text
            style={{
              fontFamily: setFontFor("PlusJakartaSans", "400"),
              color: quiet,
            }}
          >
            {`${tag.label} `}
          </Text>
        )}
        {tag.kind === "score" ? tag.value : tag.text}
      </Text>
    </View>
  );
  return (
    <View
      style={{ marginTop: s(8), flexDirection: "row", columnGap: gap }}
      onLayout={(e) => setRoom(e.nativeEvent.layout.width)}
      testID="panel-tags"
    >
      {tags.slice(0, count).map((tag) => (
        <View key={tagText(tag)} testID="panel-tag" aria-label={tagText(tag)}>
          {tagView(tag)}
        </View>
      ))}
      <View
        pointerEvents="none"
        aria-hidden={true}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: 4000,
          flexDirection: "row",
          opacity: 0,
        }}
      >
        {tags.map((tag) => (
          <View
            key={tagText(tag)}
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              setWidths((now) =>
                now[tagText(tag)] === w ? now : { ...now, [tagText(tag)]: w },
              );
            }}
          >
            {tagView(tag)}
          </View>
        ))}
      </View>
    </View>
  );
}
