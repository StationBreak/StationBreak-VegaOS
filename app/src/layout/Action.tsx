// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { Text } from "./Text";
import type { GuideColors } from "./guideTheme";
import { useThemedStyles } from "./useThemedStyles";

/** A plain text button of the shell's own screens (failed, selection messages, the debug results). */
export const Action = (props: {
  label: string;
  hint: string;
  onPress: () => void;
  preferred?: boolean;
}) => {
  const styles = useThemedStyles(stylesFor);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      role="button"
      accessibilityHint={props.hint}
      onPress={props.onPress}
      hasTVPreferredFocus={props.preferred === true}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.action, focused && styles.focused]}
    >
      <Text style={styles.label}>{props.label}</Text>
    </Pressable>
  );
};

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    action: {
      alignSelf: "flex-start",
      paddingVertical: 10,
      paddingHorizontal: 20,
      marginBottom: 12,
      borderWidth: 3,
      borderColor: "transparent",
    },
    // A ring marks the focus, not only a colour.
    focused: { borderColor: c.focusFill, backgroundColor: c.card },
    // No `flex` (the row's `name` has it): in a column it stretched the button down the screen.
    label: { color: c.textPrimary, fontSize: 28 },
  });
