// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// A question over the builder (Fire `ConfirmPanel`): under the picture, with the page still drawn, the action first and
// then the choice that keeps things as they are, which has the focus. The caller covers its page (`CoveredContext`)
// and closes the question on Back.

import React from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import { TVFocusGuideView } from "@amazon-devices/react-native-kepler";
import { Text } from "../layout/Text";
import { SetupButton } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { pictureRect } from "../layout/pictureRect";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { useScaledStyles } from "../layout/useScaledStyles";

export interface Question {
  readonly text: string;
  readonly action: string;
  readonly keep: string;
  readonly onAction: () => void;
}

export function BuilderQuestion(props: {
  readonly question: Question;
  readonly onKeep: () => void;
}): React.JSX.Element {
  const { question } = props;
  const styles = useScaledStyles(stylesFor);
  const { width } = useWindowDimensions();
  const hole = pictureRect(width, useSafeInsets());
  return (
    <TVFocusGuideView
      style={[
        styles.panel,
        { left: hole.left, top: hole.top + hole.height, width: hole.width },
      ]}
      trapFocusUp
      trapFocusDown
      trapFocusLeft
      trapFocusRight
    >
      <Text aria-live="assertive" style={styles.text}>
        {question.text}
      </Text>
      <SetupButton
        label={question.action}
        onPress={() => {
          props.onKeep();
          question.onAction();
        }}
      />
      <SetupButton label={question.keep} preferred onPress={props.onKeep} />
    </TVFocusGuideView>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    panel: {
      position: "absolute",
      marginTop: dp(16),
      padding: dp(16),
      rowGap: dp(8),
      backgroundColor: c.page,
    },
    text: { color: c.textPrimary, fontSize: dp(18) },
  });
