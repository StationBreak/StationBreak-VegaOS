// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { View } from "react-native";

// How far through its slot a programme on now is (Fire `Progress`, GuidePanel.kt): a thin rounded line, the rule colour behind and the accent
// over the part done. Decorative: the time line says the slot.

/** The share of the slot done at `nowMs`, 0 to 1 (0 for a slot with no length). */
export function progressOf(
  startMs: number,
  endMs: number,
  nowMs: number,
): number {
  return endMs <= startMs
    ? 0
    : Math.min(1, Math.max(0, (nowMs - startMs) / (endMs - startMs)));
}

export function ProgressLine({
  startMs,
  endMs,
  nowMs,
  height,
  track,
  fill,
}: {
  readonly startMs: number;
  readonly endMs: number;
  readonly nowMs: number;
  readonly height: number;
  readonly track: string;
  readonly fill: string;
}) {
  const done = progressOf(startMs, endMs, nowMs);
  return (
    <View
      testID="panel-progress"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        height,
        borderRadius: height / 2,
        backgroundColor: track,
        overflow: "hidden",
      }}
    >
      <View
        testID="panel-progress-done"
        style={{
          height,
          width: `${done * 100}%`,
          backgroundColor: fill,
        }}
      />
    </View>
  );
}
