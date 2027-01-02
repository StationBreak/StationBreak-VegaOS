// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { addBackListener } from "../stan/openingGate";
import { TVFocusGuideView } from "@amazon-devices/react-native-kepler";
import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { DIALOG_SCRIM } from "../layout/guideTheme";
import { SET_COLORS, SET_RADIUS } from "../layout/setTheme";
import { setFontFor } from "../layout/setType";
import { Text } from "../layout/Text";
import { useScaledStyles } from "../layout/useScaledStyles";
import { SetLookContext, SetupButton } from "./SetupFrame";
import { CLEARTEXT_TEXT } from "./setupText";

// The cleartext confirmation (the Fire app's `CleartextDialog`, ADR-0014), in the set's night look. Cancel is the safe choice and has
// the focus first; Back cancels. The fallback case (http reached after https failed) has its own wording. It lies over the dimmed server
// screen, whose controls are unfocusable meanwhile (`CoveredContext`). Not React Native's `Modal`: its window would draw over Stan's
// opening when launch asks again, and it takes Back away from `openingGate`.

export const CleartextDialog = ({
  byFallback,
  onConfirm,
  onCancel,
}: {
  readonly byFallback: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) => {
  const styles = useScaledStyles(stylesFor);
  useEffect(() => {
    const sub = addBackListener(() => {
      onCancel();
      return true;
    });
    return () => sub.remove();
  }, [onCancel]);
  return (
    <SetLookContext.Provider value="dark">
      <View style={styles.scrim} testID="cleartext-dialog">
        {/* The platform's trap: focus stays on the card whatever Vega makes of `focusable={false}` behind it. */}
        <TVFocusGuideView
          style={styles.trap}
          trapFocusUp
          trapFocusDown
          trapFocusLeft
          trapFocusRight
        >
          <View style={styles.card}>
            <View style={styles.titleBar}>
              <Text style={styles.title} role="heading">
                {CLEARTEXT_TEXT.title}
              </Text>
            </View>
            <Text style={styles.body}>
              {byFallback
                ? CLEARTEXT_TEXT.bodyFallback
                : CLEARTEXT_TEXT.bodyPublic}
            </Text>
            <View style={styles.buttons}>
              <SetupButton
                label={CLEARTEXT_TEXT.cancel}
                onPress={onCancel}
                preferred
                testID="cleartext-cancel"
              />
              <SetupButton
                label={CLEARTEXT_TEXT.confirm}
                onPress={onConfirm}
                testID="cleartext-confirm"
              />
            </View>
          </View>
        </TVFocusGuideView>
      </View>
    </SetLookContext.Provider>
  );
};

const stylesFor = (_: unknown, dp: (n: number) => number) => {
  const set = SET_COLORS.dark;
  return StyleSheet.create({
    scrim: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: DIALOG_SCRIM,
      alignItems: "center",
      justifyContent: "center",
    },
    trap: { width: "100%", alignItems: "center" },
    // Fire's card: the panel colour inside a seam edge, the title on a jade bar.
    card: {
      width: "100%",
      maxWidth: dp(720),
      padding: dp(32),
      gap: dp(20),
      backgroundColor: set.panel,
      borderRadius: dp(SET_RADIUS.banner),
      borderWidth: dp(1.5),
      borderColor: set.seam,
    },
    titleBar: {
      padding: dp(12),
      borderRadius: dp(6),
      backgroundColor: set.jade,
    },
    title: {
      fontFamily: setFontFor("Jost", "700"),
      fontSize: dp(24),
      color: set.textPrimary,
    },
    body: {
      fontFamily: setFontFor("PlusJakartaSans", "500"),
      fontSize: dp(14),
      color: set.textPrimary,
    },
    buttons: { flexDirection: "row", gap: dp(20) },
  });
};
