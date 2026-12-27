// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useContext, useState } from "react";
import { StyleSheet } from "react-native";
import type { GuideColors } from "../layout/guideTheme";
import { Text } from "../layout/Text";
import { useSetupType } from "../layout/useSetupType";
import { useThemedStyles } from "../layout/useThemedStyles";
import { OpeningCovers } from "../stan/openingGate";
import { welcomeCueFor } from "../stan/stanCues";
import {
  BodyText,
  SetupButton,
  SetupScaffold,
  StepHeadline,
} from "./SetupFrame";
import { WELCOME_TEXT } from "./setupText";

// The welcome screen (the Fire app's `WelcomeDestination`): what StationBreak needs from the viewer and one button, "Get started", which
// has the focus. Launch opens it when nothing is stored, with nothing beneath it, so Back leaves the app. Stan greets by the hour, once the
// opening has handed over.

export const WelcomeScreen = ({
  onGetStarted,
  hourOfDay = () => new Date().getHours(),
}: {
  readonly onGetStarted: () => void;
  /** The TV's local hour, 0 to 23, read once (tests pass their own). */
  readonly hourOfDay?: () => number;
}) => {
  const styles = useThemedStyles(stylesFor);
  const type = useSetupType();
  const [cue] = useState(() => welcomeCueFor(hourOfDay()));
  const covered = useContext(OpeningCovers);
  return (
    <SetupScaffold cue={covered ? null : cue}>
      <StepHeadline headline={WELCOME_TEXT.title} step={null} />
      <Text style={[styles.tagline, type.tagline]}>{WELCOME_TEXT.tagline}</Text>
      <BodyText muted>{WELCOME_TEXT.body}</BodyText>
      <SetupButton
        label={WELCOME_TEXT.getStarted}
        onPress={onGetStarted}
        emphasis
        preferred
        testID="welcome-get-started"
      />
    </SetupScaffold>
  );
};

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({ tagline: { color: c.textPrimary } });
