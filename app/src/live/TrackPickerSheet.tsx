// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect } from "react";
import { AccessibilityInfo, View } from "react-native";
import { Text } from "../layout/Text";
import { guideProse, guideText } from "../layout/typography";
import { GUIDE_COLORS } from "../layout/guideTheme";
import type { PickerView } from "./actionsRow";
import { chromeSurface } from "./chromeSurface";
import { oneLine } from "./oneLine";

// The picker a chip opens, as Fire's `TrackPicker` (feature/live ui/TrackPicker.kt, v1.0.0): the rows of one chip in the banner's chrome,
// over the banner, 340 dp wide, at most eight rows in view. The row that plays has the banner's card fill, a semibold text and a dot; the
// row under the D-pad has the accent fill and the focus text, and its dot takes the text colour. Sizes are Fire's dp at 2x, scaled to the
// screen. The keys are the screen's (`LiveScreen.handlePickerKey`); this draws.

/** The sheet's width in Fire's dp (`PickerWidth`). */
export const PICKER_WIDTH_DP = 340;

/**
 * Where the sheet's left edge goes: at its chip's left edge, but never so far right that the sheet ends past `safeRight`, nor left of
 * `safeLeft` (Fire `pickerLeft`). All in the same unit from the screen's left edge.
 */
export function pickerLeft(
  chipLeft: number,
  safeLeft: number,
  safeRight: number,
  width: number,
): number {
  return Math.max(safeLeft, Math.min(chipLeft, safeRight - width));
}

/** What a row says to a screen reader (Fire `PickerRowButton`: its text, "playing now", and "brief pause" when it says so). */
export function rowSpoken(
  row: PickerView["rows"][number],
  heading: boolean,
): string {
  return [
    row.label,
    ...(row.current ? ["playing now"] : []),
    ...(row.pause || heading ? ["brief pause"] : []),
  ].join(", ");
}

export function TrackPickerSheet(props: {
  readonly picker: PickerView;
  readonly s: (px: number) => number;
  /** The sheet's left edge and its distance from the bottom of the screen. */
  readonly left: number;
  readonly bottom: number;
}): React.JSX.Element {
  const { picker, s, left, bottom } = props;
  const colors = GUIDE_COLORS.dark;
  // Fire's rows are real focused buttons, so each move is read; ours are drawn, so it is said.
  const under = picker.rows[picker.focus];
  const said = under === undefined ? null : rowSpoken(under, picker.heading);
  useEffect(() => {
    if (said !== null) AccessibilityInfo.announceForAccessibility(said);
  }, [said]);
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={{
        position: "absolute",
        left,
        bottom,
        width: s(PICKER_WIDTH_DP * 2),
        padding: s(12),
        ...chromeSurface(s),
      }}
    >
      {picker.heading && (
        <Text
          numberOfLines={1}
          style={{
            paddingHorizontal: s(24),
            paddingVertical: s(8),
            ...oneLine(s(22)),
            ...guideText("400"),
            color: colors.textSecondary,
          }}
        >
          brief pause
        </Text>
      )}
      {picker.rows.map((row, index) => {
        const focused = index === picker.focus;
        const ink = focused ? colors.focusText : colors.textPrimary;
        return (
          <View
            key={index}
            accessible
            accessibilityRole="button"
            accessibilityLabel={rowSpoken(row, picker.heading)}
            accessibilityState={{ selected: row.current }}
            style={{
              minHeight: s(64),
              marginTop: index === 0 ? 0 : s(4),
              paddingHorizontal: s(24),
              borderRadius: 4,
              flexDirection: "row",
              alignItems: "center",
              backgroundColor: focused
                ? colors.focusFill
                : row.current
                  ? colors.card
                  : "transparent",
            }}
          >
            {/* The playing row's dot, with its room on every row so the texts line up. */}
            <View
              style={{
                width: s(10),
                height: s(10),
                borderRadius: s(5),
                marginRight: s(16),
                opacity: row.current ? 1 : 0,
                backgroundColor: focused ? colors.focusText : colors.focusFill,
              }}
            />
            <Text
              numberOfLines={2}
              style={{
                flex: 1,
                ...guideProse(s(24), row.current ? "600" : "500"),
                color: ink,
              }}
            >
              {row.label}
            </Text>
            {row.pause && (
              <Text
                numberOfLines={1}
                style={{
                  marginLeft: s(24),
                  ...oneLine(s(22)),
                  ...guideText("400"),
                  color: ink,
                }}
              >
                brief pause
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}
