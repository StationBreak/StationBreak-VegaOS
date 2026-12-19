// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, View } from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import { useGuideColors } from "../layout/GuideThemeContext";

// The drawn checkbox of a library row (Fire `LibrariesScreen.TickBox`): a rounded square outlined in the text colour, filled with the
// accent and marked with a tick in the accent's text colour when ticked. Decoration only: the row it sits in carries the checkbox role and
// the state, so this has no semantics and takes no focus.

export const TICK_BOX_SIZE = 36;
// Fire's tick: two round-capped strokes from (22, 52) down to (42, 72) and up to (78, 30) of a 100-wide box.
export const TICK_PATH = "M22 52 L42 72 L78 30";

/** `dp` draws it at Fire's 28 dp box, 3 dp outline and 4 dp corners in the window's scale; without it, at `TICK_BOX_SIZE` (the panel's). */
export const TickBox = ({
  ticked,
  dp,
}: {
  readonly ticked: boolean;
  readonly dp?: (n: number) => number;
}) => {
  const styles = useThemedStyles(stylesFor);
  const colors = useGuideColors();
  return (
    <View
      style={[
        styles.box,
        dp !== undefined && {
          width: dp(28),
          height: dp(28),
          borderWidth: dp(3),
          borderRadius: dp(4),
        },
        ticked && styles.boxTicked,
      ]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {ticked && (
        <Svg width="100%" height="100%" viewBox="0 0 100 100">
          <Path
            d={TICK_PATH}
            fill="none"
            stroke={colors.focusText}
            strokeWidth={11}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      )}
    </View>
  );
};

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    box: {
      width: TICK_BOX_SIZE,
      height: TICK_BOX_SIZE,
      borderRadius: 4,
      borderWidth: 3,
      borderColor: c.textPrimary,
      backgroundColor: "transparent",
    },
    boxTicked: { backgroundColor: c.focusFill },
  });
