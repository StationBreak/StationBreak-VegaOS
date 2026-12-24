// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The name step of a copy (Fire `NameStep`): its name, the number it takes, and Save and watch. Back leaves it unsaved.

import React, { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../layout/Text";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import { addBackListener } from "../stan/openingGate";
import type { GuideColors } from "../layout/guideTheme";
import { useScreenPadding } from "../layout/ScreenFitContext";
import { useScaledStyles } from "../layout/useScaledStyles";

export function CopyChannelScreen(props: {
  readonly name: string;
  readonly number: number | null;
  /** Why the last Save did nothing. */
  readonly problem: string | null;
  readonly onSave: (name: string) => void;
  readonly onBack: () => void;
  /** What is being copied, under the button (`copySummary`). */
  readonly summary: string;
}): React.JSX.Element {
  const { onBack } = props;
  const padding = useScreenPadding();
  const styles = useScaledStyles(stylesFor);
  const [name, setName] = useState(props.name);
  useEffect(() => {
    const sub = addBackListener(() => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);
  return (
    // Both margins, so half the page ends left of the picture's hole.
    <View style={[styles.screen, padding]}>
      <View style={styles.column}>
        <Text style={styles.text}>Copy to customise</Text>
        <SetupField
          label="Name"
          hint="Name"
          value={name}
          onChangeText={setName}
        />
        {props.number === null ? null : (
          <Text style={styles.text}>{`Number  ${props.number}`}</Text>
        )}
        {props.problem === null ? null : (
          <Text aria-live="polite" style={styles.text}>
            {props.problem}
          </Text>
        )}
        <SetupButton
          label="Save and watch"
          preferred
          onPress={() => props.onSave(name)}
        />
        <Text numberOfLines={2} style={styles.note}>
          {props.summary}
        </Text>
      </View>
    </View>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    // No ground of its own: the live picture shows through its hole (#473).
    screen: { flex: 1 },
    column: { width: "50%", rowGap: dp(8) },
    text: { color: c.textPrimary, fontSize: dp(16) },
    note: { color: c.textSecondary, fontSize: dp(14) },
  });
