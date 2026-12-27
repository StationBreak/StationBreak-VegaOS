// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, View } from "react-native";

// The screen reader's one voice for a focus that is drawn, not real (Fire `announcingFocus`; its buttons and rows take real focus): an
// unseen polite live region whose label changes as the focus moves. Vega's guide asks for `aria-live` over `announceForAccessibility`:
// https://developer.amazon.com/docs/react-native-vega/0.83/accessibility

export function SpokenFocus(props: {
  /** What the focus is on; empty when another voice speaks. */
  readonly words: string;
  /** Its state, when it has one (a tick). */
  readonly value?: string;
}): React.JSX.Element {
  return (
    <View
      accessible
      aria-live="polite"
      aria-label={props.words}
      accessibilityValue={
        props.value === undefined ? undefined : { text: props.value }
      }
      style={styles.voice}
    />
  );
}

const styles = StyleSheet.create({
  voice: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
