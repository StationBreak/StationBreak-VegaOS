// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The set's key caps and hint row (Fire core/ui SetSheet.kt `SetKeyCap`, `SetKeyHint`, `SetKeyHintRow` at cf592f27, SPEC 3.3): a cream
// key name on a jade gradient with a jadeite rim, OK the one round cap.
import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { dpFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { spokenHint, type KeyHintPair } from "../layout/keyHints";
import { JADE_RIM, SET_COLORS, SET_RADIUS } from "../layout/setTheme";
import { setFontFor, setRole } from "../layout/setType";
import { Text } from "../layout/Text";
import { Wash } from "./Wash";

const CAP_TOP = "#105A47";
const CAP_BOTTOM = "#08372B";
/** Fire's dp: the cap's height and rim. */
const CAP_HEIGHT = 18;
const CAP_RIM = 1;

const CAP_STOPS = [
  { offset: 0, color: CAP_TOP },
  { offset: 1, color: CAP_BOTTOM },
];

export function SetKeyCap({
  label,
  round = false,
}: {
  readonly label: string;
  readonly round?: boolean;
}) {
  const { width } = useWindowDimensions();
  const dp = dpFor(width);
  const height = dp(CAP_HEIGHT);
  const radius = round ? height / 2 : dp(SET_RADIUS.keyCap);
  const rim = dp(CAP_RIM);
  return (
    <View
      style={[
        styles.cap,
        { height, minWidth: height, paddingHorizontal: dp(6.5) },
      ]}
    >
      <Wash id="capRim" stops={JADE_RIM.stops} diagonal radius={radius} />
      <View
        style={[styles.fill, { left: rim, top: rim, right: rim, bottom: rim }]}
      >
        <Wash id="capFill" stops={CAP_STOPS} radius={radius - rim} />
      </View>
      <Text
        numberOfLines={1}
        style={{
          fontFamily: setFontFor("PlusJakartaSans", "800"),
          fontSize: dp(12),
          // Cream in both appearances: the cap is dark in both.
          color: SET_COLORS.dark.textPrimary,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

/** Caps with their actions, 13 dp apart, read out as one line. */
export function SetKeyHintRow({
  pairs,
}: {
  readonly pairs: readonly KeyHintPair[];
}) {
  const { theme } = useGuideTheme();
  const { width } = useWindowDimensions();
  const dp = dpFor(width);
  return (
    <View
      testID="key-hint-row"
      accessible
      aria-label={spokenHint(pairs)}
      style={[styles.row, { columnGap: dp(13) }]}
    >
      {pairs.map((p) => (
        <View key={p.key} style={styles.pair} testID="key-hint">
          <SetKeyCap label={p.key} round={p.round} />
          <Text
            numberOfLines={1}
            style={[
              setRole("sentence", width),
              {
                color: SET_COLORS[theme].textSecondary,
                marginLeft: dp(5),
              },
            ]}
          >
            {p.action}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  cap: { justifyContent: "center", alignItems: "center" },
  fill: { position: "absolute" },
  row: { flexDirection: "row", alignItems: "center" },
  pair: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
});
