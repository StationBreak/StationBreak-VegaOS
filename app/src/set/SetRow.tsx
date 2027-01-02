// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The set's settings row and the value at its right (Fire core/ui SetRow.kt at cf592f27, SPEC 3.7): at rest a faint fill and a seam
// rim, so no amber at all; under the D-pad the amber fill, a 2 dp amber rim inside the bounds and a lamp bar at the left. Nothing
// scales. Both rims are drawn over the row, so a move never shifts it.
import React from "react";
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import { dpFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import {
  SET_COLORS,
  SET_FOCUS,
  SET_RADIUS,
  SET_ROW_RESTING_FILL,
} from "../layout/setTheme";
import { setFontFor } from "../layout/setType";
import { Text } from "../layout/Text";

/** Fire's dp: the resting rim, and the dots. */
const RESTING_BORDER = 0.75;
const PIP_SIZE = 5;
const PIP_GAP = 4;
const VALUE_GAP = 6;

export function SetRowBox({
  focused,
  style,
  children,
  ...props
}: Omit<ViewProps, "style"> & {
  readonly focused: boolean;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useGuideTheme();
  const { width } = useWindowDimensions();
  const dp = dpFor(width);
  const colors = SET_COLORS[theme];
  const borderRadius = dp(SET_RADIUS.cell);
  return (
    <View
      {...props}
      style={[
        {
          borderRadius,
          backgroundColor: focused ? colors.focusFill : SET_ROW_RESTING_FILL,
        },
        style,
      ]}
    >
      <View
        testID={focused ? "set-row-focus" : "set-row-rim"}
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius,
            borderWidth: focused
              ? dp(SET_FOCUS.outlineWidth)
              : dp(RESTING_BORDER),
            borderColor: focused ? colors.focusAmber : colors.seam,
          },
        ]}
      />
      {focused && (
        <View
          pointerEvents="none"
          style={[styles.lamp, { left: dp(SET_FOCUS.outlineWidth) }]}
        >
          <View
            style={{
              width: dp(SET_FOCUS.lampWidth),
              height: dp(SET_FOCUS.settingsLampHeight),
              borderRadius: dp(SET_FOCUS.lampRadius),
              backgroundColor: colors.focusAmber,
            }}
          />
        </View>
      )}
      {children}
    </View>
  );
}

/** A row's words: 14 sp, SemiBold, and ExtraBold while the row is focused. */
export function setRowText(width: number, focused: boolean) {
  return {
    fontFamily: setFontFor(
      "PlusJakartaSans",
      focused
        ? SET_FOCUS.settingsRowFocusedWeight
        : SET_FOCUS.settingsRowWeight,
    ),
    fontSize: dpFor(width)(14),
  };
}

/** A choice's `‹ value ›` and a dot for each of its values, the chosen one filled. Only the focused row's arrows and dot are amber. */
export function SetValueDots({
  value,
  count,
  index,
  focused,
}: {
  readonly value: string;
  readonly count: number;
  readonly index: number;
  readonly focused: boolean;
}) {
  const { theme } = useGuideTheme();
  const { width } = useWindowDimensions();
  const dp = dpFor(width);
  const colors = SET_COLORS[theme];
  const words = {
    fontFamily: setFontFor("PlusJakartaSans", "700"),
    fontSize: dp(14),
  };
  const arrow = [
    words,
    { color: focused ? colors.focusAmber : colors.textSecondary },
  ];
  return (
    <View style={[styles.value, { columnGap: dp(VALUE_GAP) }]}>
      <Text style={arrow} aria-hidden={true}>
        {"\u2039"}
      </Text>
      <Text style={[words, styles.word, { color: colors.textPrimary }]}>
        {value}
      </Text>
      <Text style={arrow} aria-hidden={true}>
        {"\u203A"}
      </Text>
      <View
        testID="set-pips"
        style={[styles.value, { columnGap: dp(PIP_GAP) }]}
        aria-hidden={true}
      >
        {Array.from({ length: count }, (_, i) => (
          <View
            key={i}
            style={{
              width: dp(PIP_SIZE),
              height: dp(PIP_SIZE),
              borderRadius: dp(PIP_SIZE) / 2,
              backgroundColor:
                i !== index
                  ? colors.seam
                  : focused
                    ? colors.focusAmber
                    : colors.jadeHighlight,
            }}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  lamp: { position: "absolute", top: 0, bottom: 0, justifyContent: "center" },
  value: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  word: { flexShrink: 0 },
});
