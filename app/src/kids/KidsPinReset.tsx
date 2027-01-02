// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useMemo } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { SetKeyHintRow } from "../set/SetKeyHints";
import { SetPanel, SetSheetHeader } from "../set/SetPanel";
import { Text } from "../layout/Text";
import { dpFor } from "../layout/designScale";
import { SET_TABULAR, setFontFor, setRole } from "../layout/setType";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { SET_COLORS, type SetColors } from "../layout/setTheme";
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
  const set = SET_COLORS[useGuideTheme().theme];
  const styles = useMemo(() => stylesFor(width, set), [width, set]);
  const code = state?.kind === "Code" ? state.code : null;
  return (
    <SetPanel
      accessible
      aria-label={`${RESET_TITLE}. ${RESET_STEPS} ${spokenReset(state)}`}
      aria-live="polite"
    >
      <SetSheetHeader title={RESET_TITLE} breadcrumb="Family Mode" />
      <Text style={styles.steps}>{RESET_STEPS}</Text>
      <View style={styles.codeRoom}>
        {code !== null && (
          <Text style={[SET_TABULAR, styles.code]} aria-hidden={true}>
            {code}
          </Text>
        )}
      </View>
      <View style={styles.statusRoom}>
        <Text style={styles.status}>{statusText(state)}</Text>
      </View>
      <View style={styles.hints}>
        <SetKeyHintRow pairs={resetHint(state)} />
      </View>
    </SetPanel>
  );
}

function stylesFor(width: number, set: SetColors) {
  const dp = dpFor(width);
  const sentence = setRole("sentence", width);
  // Fire `guideProse`: 1.2x the size.
  const words = {
    ...sentence,
    lineHeight: (sentence.fontSize ?? 0) * 1.2,
    color: set.textPrimary,
  };
  return StyleSheet.create({
    steps: { ...words, marginTop: dp(12), paddingHorizontal: dp(10) },
    // A room of its own, so the status does not move when the code arrives.
    codeRoom: {
      minHeight: dp(52),
      alignItems: "center",
      justifyContent: "center",
      marginTop: dp(12),
    },
    code: {
      color: set.textPrimary,
      fontFamily: setFontFor("Jost", "700"),
      fontSize: dp(44),
      letterSpacing: dp(8),
    },
    statusRoom: { minHeight: dp(72), marginTop: dp(12) },
    status: { ...words, textAlign: "center" },
    hints: { marginTop: "auto" },
  });
}
