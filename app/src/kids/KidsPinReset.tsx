// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useMemo } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { KeyHintRow } from "../layout/KeyHintRow";
import { Text } from "../layout/Text";
import { scaleFor } from "../layout/designScale";
import { guideProse, guideText } from "../layout/typography";
import { leftPanelStyle } from "../layout/fitLayout";
import { useGuideColors } from "../layout/GuideThemeContext";
import type { GuideColors } from "../layout/guideTheme";
import { useSafeInsets } from "../layout/ScreenFitContext";
import type { Insets } from "../layout/screenFit";
import {
  RESET_STEPS,
  RESET_TITLE,
  resetHint,
  spokenReset,
  statusText,
  type ResetState,
} from "./pinReset";

// The reset of a forgotten Family Mode PIN, over the Settings sheet in the PIN pad's place (Fire `GuideKidsPinReset.kt` at v1.0.0): the
// title, what an administrator does with the code, the code large once the server has given one, what the request says now and the hint row.
// It shows what `state` holds; the request itself (`pinRecovery.ts`) and the keys are the pad's. A screen reader hears one polite live region
// on the sheet: the code digit by digit with the status, so the code is said once as it arrives.

export function KidsPinReset({ state }: { readonly state: ResetState }) {
  const { width } = useWindowDimensions();
  const insets = useSafeInsets();
  const colors = useGuideColors();
  const styles = useMemo(
    () => stylesFor(width, insets, colors),
    [width, insets, colors],
  );
  const code = state?.kind === "Code" ? state.code : null;
  return (
    <View
      style={styles.panel}
      accessible
      aria-label={`${RESET_TITLE}. ${RESET_STEPS} ${spokenReset(state)}`}
      aria-live="polite"
    >
      <Text
        style={styles.title}
        aria-level={1}
        numberOfLines={1}
        ellipsizeMode="clip"
      >
        {RESET_TITLE}
      </Text>
      <Text style={styles.steps}>{RESET_STEPS}</Text>
      <View style={styles.codeRoom}>
        {code !== null && (
          <Text style={styles.code} aria-hidden={true}>
            {code}
          </Text>
        )}
      </View>
      <View style={styles.statusRoom}>
        <Text style={styles.status}>{statusText(state)}</Text>
      </View>
      <View style={styles.hints}>
        <KeyHintRow pairs={resetHint(state)} />
      </View>
    </View>
  );
}

function stylesFor(width: number, insets: Insets, colors: GuideColors) {
  const s = scaleFor(width);
  return StyleSheet.create({
    panel: {
      position: "absolute",
      left: 0,
      top: 0,
      bottom: 0,
      ...leftPanelStyle(s, insets, colors),
      backgroundColor: colors.sheet,
    },
    title: {
      color: colors.textPrimary,
      fontSize: s(48),
      lineHeight: s(48),
      ...guideText("600"),
    },
    steps: {
      color: colors.textPrimary,
      ...guideProse(s(32)),
      marginTop: s(24),
    },
    // A room of its own, so the status does not move when the code arrives.
    codeRoom: {
      minHeight: s(104),
      alignItems: "center",
      justifyContent: "center",
      marginTop: s(24),
    },
    code: {
      color: colors.textPrimary,
      fontSize: s(88),
      letterSpacing: s(16),
      ...guideText("700"),
    },
    statusRoom: { minHeight: s(144), marginTop: s(24) },
    status: {
      color: colors.textPrimary,
      ...guideProse(s(32), "500"),
      textAlign: "center",
    },
    hints: { marginTop: "auto" },
  });
}
