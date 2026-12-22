// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { dpFor } from "../layout/designScale";
import { GUIDE_COLORS, withAlpha } from "../layout/guideTheme";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { Text } from "../layout/Text";
import { guideText } from "../layout/typography";
import { ProgressSpinner } from "../setup/ProgressSpinner";

// The transport strip, as Fire's `TransportStrip` (feature/live/.../ui/TransportStrip.kt, v1.0.0): a chip at the safe area's top left with the
// words ("Paused", "20 seconds behind") and, while a seek is under way, a turning arc. Its ground is Fire's `chromeSurface` (BannerTheme.kt):
// the page colour at 92% inside a 1 dp line with 2 dp corners, always Dark. Sizes are Fire's dp.

/** What a screen reader is told for the arc (Fire `live_transport_seeking`). */
const SEEKING = "Seeking";
const SURFACE_ALPHA = 0.92;

export function TransportStrip({
  line,
  seeking,
}: {
  /** The strip's words; "" for none. */
  readonly line: string;
  /** A seek has not landed yet. */
  readonly seeking: boolean;
}) {
  const insets = useSafeInsets();
  const dp = dpFor(useWindowDimensions().width);
  const colors = GUIDE_COLORS.dark;
  if (line === "" && !seeking) return null;
  return (
    <View
      testID="transport-strip"
      aria-live="polite"
      style={[
        styles.strip,
        {
          left: insets.left,
          top: insets.top,
          gap: dp(12),
          paddingHorizontal: dp(12),
          paddingVertical: dp(8),
          borderWidth: dp(1),
          borderRadius: dp(2),
          borderColor: colors.line,
          backgroundColor: withAlpha(colors.page, SURFACE_ALPHA),
        },
      ]}
    >
      {line !== "" && (
        <Text
          numberOfLines={1}
          style={{
            color: colors.textPrimary,
            fontSize: dp(12),
            ...guideText("500"),
          }}
        >
          {line}
        </Text>
      )}
      {seeking && (
        <ProgressSpinner
          label={SEEKING}
          color={colors.focusFill}
          sizeDp={22}
          stroke={3}
          turnMs={900}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { position: "absolute", flexDirection: "row", alignItems: "center" },
});
