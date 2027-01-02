// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The set's settings panel (Fire core/ui SetSheet.kt `SettingsSheet`, `SetSheetHeader` and Sheet.kt at cf592f27, SPEC 3.8): the one
// left sheet of Settings and of the pages over it, and the jade plate with a page's title. The same width on every page, in the viewer's
// appearance; the plate is dark in both.
import React from "react";
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewProps,
} from "react-native";
import { dpFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { useSafeInsets } from "../layout/ScreenFitContext";
import type { Insets } from "../layout/screenFit";
import {
  JADE_RIM,
  SET_COLORS,
  SET_PLATE,
  SET_SCRIM,
  type SetColors,
} from "../layout/setTheme";
import { setFontFor, setRole } from "../layout/setType";
import { Text } from "../layout/Text";
import { Wash } from "./Wash";

/** Fire's dp: the panel from the safe area's edge (`SetSheet.Width`), its seam line and its inner padding. */
const SHEET_WIDTH = 446;
const SEAM = 1;
const INNER_PADDING = 16;
const PLATE_RADIUS = 8;
const PLATE_RIM = 1.25;
const PLATE_PADDING = 10;

/**
 * The panel runs to the screen's edge and what is on it keeps to the safe area (screen fit); its inner width is the same at either fit,
 * so only the margin moves. The seam is inside the width.
 */
export function setPanelStyle(
  width: number,
  insets: Insets,
  colors: SetColors,
) {
  const dp = dpFor(width);
  return {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: dp(SHEET_WIDTH) + insets.left,
    paddingLeft: insets.left,
    paddingTop: insets.top,
    paddingBottom: insets.bottom,
    paddingRight: dp(INNER_PADDING),
    borderRightWidth: dp(SEAM),
    borderRightColor: colors.seam,
    backgroundColor: colors.sheetBottom,
  } as const;
}

/** The panel's vertical gradient, filling its parent. */
export function SetPanelGround() {
  const { theme } = useGuideTheme();
  const colors = SET_COLORS[theme];
  return (
    <Wash
      id="setPanel"
      stops={[
        { offset: 0, color: colors.sheetTop },
        { offset: 1, color: colors.sheetBottom },
      ]}
    />
  );
}

/** With `scrim` the screen behind is dimmed; a page over another sheet leaves it out, so the dimming does not double. */
export function SetPanel({
  scrim = false,
  children,
  ...props
}: Omit<ViewProps, "style"> & { readonly scrim?: boolean }) {
  const { theme } = useGuideTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeInsets();
  return (
    <>
      {scrim && (
        <View testID="set-scrim" pointerEvents="none" style={styles.scrim} />
      )}
      <View
        testID="set-panel"
        {...props}
        style={setPanelStyle(width, insets, SET_COLORS[theme])}
      >
        <SetPanelGround />
        {children}
      </View>
    </>
  );
}

/** The plate at the top of a settings page: the title, under a small `breadcrumb` on the pages below Settings. */
export function SetSheetHeader({
  title,
  breadcrumb,
  onLayout,
  testID,
}: {
  readonly title: string;
  readonly breadcrumb?: string;
  readonly onLayout?: ViewProps["onLayout"];
  readonly testID?: string;
}) {
  const { width } = useWindowDimensions();
  const dp = dpFor(width);
  const radius = dp(PLATE_RADIUS);
  const rim = dp(PLATE_RIM);
  return (
    <View
      testID={testID}
      onLayout={onLayout}
      style={{ padding: dp(PLATE_PADDING) }}
    >
      <Wash id="plateRim" stops={JADE_RIM.stops} diagonal radius={radius} />
      <View
        style={{
          position: "absolute",
          left: rim,
          top: rim,
          right: rim,
          bottom: rim,
        }}
      >
        <Wash id="plate" stops={SET_PLATE} diagonal radius={radius - rim} />
      </View>
      {breadcrumb !== undefined && (
        <Text
          numberOfLines={1}
          style={{
            fontFamily: setFontFor("PlusJakartaSans", "700"),
            fontSize: dp(12),
            color: SET_COLORS.dark.jadeHighlight,
          }}
        >
          {breadcrumb.toUpperCase()}
        </Text>
      )}
      {/* One line, cut with an ellipsis, as Fire's `SetSheetHeader`. */}
      <Text
        role="heading"
        numberOfLines={1}
        ellipsizeMode="tail"
        style={[
          setRole("settingsTitle", width),
          { color: SET_COLORS.dark.textPrimary },
        ]}
      >
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: SET_SCRIM },
});
