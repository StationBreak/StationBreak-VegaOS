// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { addBackListener } from "../stan/openingGate";
import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import type { GuideColors } from "../layout/guideTheme";
import { Text } from "../layout/Text";
import { useScaledStyles } from "../layout/useScaledStyles";
import { useSetupType } from "../layout/useSetupType";
import { BodyText, SetupButton } from "./SetupFrame";
import { CLEARTEXT_TEXT } from "./setupText";

// The cleartext confirmation (the Fire app's `CleartextDialog`, ADR-0014). Cancel is the safe choice and has the focus first; Back
// cancels. The fallback case (http reached after https failed) has its own wording. It stands alone on the page, with no Stan, while
// it is up: the screen under it is not drawn, so none of its controls can take a key (Fire's dialog window does the same).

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
  const type = useSetupType();
  useEffect(() => {
    const sub = addBackListener(() => {
      onCancel();
      return true;
    });
    return () => sub.remove();
  }, [onCancel]);
  return (
    <View style={styles.page} testID="cleartext-dialog">
      <View style={styles.card}>
        <Text style={[styles.title, type.subhead]} role="heading">
          {CLEARTEXT_TEXT.title}
        </Text>
        <BodyText>
          {byFallback ? CLEARTEXT_TEXT.bodyFallback : CLEARTEXT_TEXT.bodyPublic}
        </BodyText>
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
    </View>
  );
};

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    page: {
      flex: 1,
      backgroundColor: c.page,
      alignItems: "center",
      justifyContent: "center",
    },
    // Fire's card: tv-material's `surface` (ink, the page colour) inside a `surfaceVariant` (panel) edge, 16 dp corners.
    card: {
      width: "100%",
      maxWidth: dp(720),
      padding: dp(32),
      gap: dp(20),
      backgroundColor: c.page,
      borderRadius: dp(16),
      borderWidth: dp(2),
      borderColor: c.card,
    },
    title: { color: c.textPrimary },
    buttons: { flexDirection: "row", gap: dp(20) },
  });
