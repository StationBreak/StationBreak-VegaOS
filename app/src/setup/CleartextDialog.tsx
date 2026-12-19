// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { addBackListener } from "../stan/openingGate";
import React, { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import type { GuideColors } from "../layout/guideTheme";
import { Text } from "../layout/Text";
import { useThemedStyles } from "../layout/useThemedStyles";
import { guideText } from "../layout/typography";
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
  const styles = useThemedStyles(stylesFor);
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
        <Text style={styles.title} role="heading">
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

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    page: {
      flex: 1,
      backgroundColor: c.page,
      alignItems: "center",
      justifyContent: "center",
    },
    card: {
      width: "100%",
      maxWidth: 720,
      padding: 32,
      gap: 24,
      backgroundColor: c.sheet,
      borderWidth: 2,
      borderColor: c.line,
    },
    title: { color: c.textPrimary, fontSize: 34, ...guideText("bold") },
    buttons: { flexDirection: "row", gap: 24 },
  });
