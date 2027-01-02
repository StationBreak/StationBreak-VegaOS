// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, View } from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { SET_COLORS } from "../layout/setTheme";

// The drawn checkbox of a library row, in Fire's two places, each filled with the text colour and marked in the ground's when ticked:
// setup's (`LibrariesScreen.TickBox`) in the set's night colours, Settings' (`LibrariesSettingsScreen.Tick`) in the viewer's appearance.
// Decoration only: the row it sits in carries the checkbox role and the state, so this has no semantics and takes no focus.

// Fire's tick: two round-capped strokes from (22, 52) down to (42, 72) and up to (78, 30) of a 100-wide box.
export const TICK_PATH = "M22 52 L42 72 L78 30";
// Settings' mark, in the 20 dp box: its points are fractions of the 14 dp inside the 3 dp padding.
const PANEL_TICK_PATH = "M3 10.7 L8.32 15.6 L17 4.4";

/** `dp` scales to the window. Setup's box is 28 dp with a 3 dp outline and 4 dp corners; `panel` is Settings' 20, 1.5 and 3. */
export const TickBox = ({
  ticked,
  dp,
  panel = false,
}: {
  readonly ticked: boolean;
  readonly dp: (n: number) => number;
  readonly panel?: boolean;
}) => {
  const { theme } = useGuideTheme();
  const colors = SET_COLORS[panel ? theme : "dark"];
  const ink = colors.textPrimary;
  const ground = colors.chassis;
  const size = dp(panel ? 20 : 28);
  const outline = dp(panel ? 1.5 : 3);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderWidth: outline,
        borderRadius: dp(panel ? 3 : 4),
        borderColor: ink,
        backgroundColor: ticked ? ink : "transparent",
      }}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {ticked && (
        // Settings' mark is measured from the box's edge, so it lies over the outline.
        <Svg
          width={panel ? size : "100%"}
          height={panel ? size : "100%"}
          style={panel && [styles.mark, { left: -outline, top: -outline }]}
          viewBox={panel ? "0 0 20 20" : "0 0 100 100"}
        >
          <Path
            d={panel ? PANEL_TICK_PATH : TICK_PATH}
            fill="none"
            stroke={ground}
            strokeWidth={panel ? 2 : 11}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      )}
    </View>
  );
};

const styles = StyleSheet.create({ mark: { position: "absolute" } });
