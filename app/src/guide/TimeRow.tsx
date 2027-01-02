// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The panel's time row (Fire `TimeRow`, GuidePanel.kt). A programme on now has its start, the time left and its end,
// spread across the panel under the progress line; anything else its slot, then the time left for a slate or a break on
// now, or how soon a later programme starts.

import React from "react";
import { View } from "react-native";
import { minutesUntil } from "./channelBox";
import { formatClock, type CellDetails } from "./guideDetails";
import type { GuideCell } from "./guideModel";
import { Text } from "../layout/Text";
import { setFontFor, SET_TABULAR } from "../layout/setType";

export function TimeRow({
  details,
  cell,
  nowMs,
  s,
  color,
  strong,
}: {
  readonly details: CellDetails;
  /** The focused cell, whose details these are. */
  readonly cell: GuideCell | undefined;
  readonly nowMs: number;
  readonly s: (px: number) => number;
  readonly color: string;
  /** How soon a later programme starts stands out from its slot. */
  readonly strong: string;
}) {
  // Fire's 11 sp.
  const text = {
    fontSize: s(22),
    fontFamily: setFontFor("PlusJakartaSans", "400"),
    ...SET_TABULAR,
    color,
  };
  if (cell === undefined) return <Text style={text}>{details.time}</Text>;
  const left = `${minutesUntil(cell.endMs, nowMs)} min left`;
  if (details.onAir && cell.kind === "programme") {
    // A screen reader is told the slot once, not its two ends.
    return (
      <View
        testID="panel-time"
        accessible
        accessibilityLabel={`${details.time}, ${left}`}
        style={{ flexDirection: "row", justifyContent: "space-between" }}
      >
        <Text style={text}>{formatClock(cell.startMs)}</Text>
        <Text style={text}>{left}</Text>
        <Text style={text}>{formatClock(cell.endMs)}</Text>
      </View>
    );
  }
  const note = details.onAir ? left : details.status;
  return (
    <View
      testID="panel-time"
      style={{ flexDirection: "row", columnGap: s(20) }}
    >
      <Text style={text}>{details.time}</Text>
      {note === "" ? null : (
        <Text style={[text, details.onAir ? null : { color: strong }]}>
          {note}
        </Text>
      )}
    </View>
  );
}
