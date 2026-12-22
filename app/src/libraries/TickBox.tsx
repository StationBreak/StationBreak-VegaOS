// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, View } from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import { useGuideColors } from "../layout/GuideThemeContext";

// The drawn checkbox of a library row, in Fire's two looks: setup's (`LibrariesScreen.TickBox`) is outlined in the text colour, filled with
// the accent and marked in the accent's text colour; Settings' (`LibrariesSettingsScreen.Tick`) is filled with the text colour and marked in
// the ground's. Decoration only: the row it sits in carries the checkbox role and
// the state, so this has no semantics and takes no focus.

// Fire's tick: two round-capped strokes from (22, 52) down to (42, 72) and up to (78, 30) of a 100-wide box.
export const TICK_PATH = "M22 52 L42 72 L78 30";
// Settings' mark, in the 24 dp box: its points are fractions of the 16 dp inside the 4 dp padding.
const PANEL_TICK_PATH = "M4 12.8 L10.08 18.4 L20 5.6";

/** `dp` scales to the window. Setup's box is 28 dp with a 3 dp outline and 4 dp corners; `panel` is Settings' 24, 2 and 3. */
export const TickBox = ({
  ticked,
  dp,
  panel = false,
}: {
  readonly ticked: boolean;
  readonly dp: (n: number) => number;
  readonly panel?: boolean;
}) => {
  const styles = useThemedStyles(stylesFor);
  const colors = useGuideColors();
  const size = dp(panel ? 24 : 28);
  const outline = dp(panel ? 2 : 3);
  return (
    <View
      style={[
        styles.box,
        {
          width: size,
          height: size,
          borderWidth: outline,
          borderRadius: dp(panel ? 3 : 4),
        },
        ticked && (panel ? styles.panelTicked : styles.boxTicked),
      ]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {ticked && (
        // Settings' mark is measured from the box's edge, so it lies over the outline.
        <Svg
          width={panel ? size : "100%"}
          height={panel ? size : "100%"}
          style={panel && [styles.mark, { left: -outline, top: -outline }]}
          viewBox={panel ? "0 0 24 24" : "0 0 100 100"}
        >
          <Path
            d={panel ? PANEL_TICK_PATH : TICK_PATH}
            fill="none"
            stroke={panel ? colors.page : colors.focusText}
            strokeWidth={panel ? 2.5 : 11}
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
    box: { borderColor: c.textPrimary, backgroundColor: "transparent" },
    boxTicked: { backgroundColor: c.focusFill },
    panelTicked: { backgroundColor: c.textPrimary },
    mark: { position: "absolute" },
  });
