// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import type { MediaServerError } from "@stationbreak/core";
import { launchCue } from "../stan/stanCues";
import { copyFor } from "./errorCopy";
import { dpFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { SET_COLORS } from "../layout/setTheme";
import { Text } from "../layout/Text";
import { ProgressSpinner } from "./ProgressSpinner";
import {
  ProblemLine,
  SetupButton,
  SetupScaffold,
  useSetupLayout,
  StepHeadline,
} from "./SetupFrame";
import { SetupSlate, useSlateText } from "./SetupSlate";
import { LAUNCH_TEXT, SERVER_TEXT } from "./setupText";

// The launch screens (the Fire app's `LaunchScreen`): while the stored setup is checked, Stan at work over the stacked wordmark and one
// line, centred on the set's slate; and the stored server that could not be asked, with the error and Retry (focused) beside Change
// server, in the setup frame.

/** "Checking your server…" under the wordmark, on the slate with no sign-off row. */
export const LaunchChecking = () => {
  const { width } = useWindowDimensions();
  const dp = dpFor(width);
  const text = useSlateText();
  const set = SET_COLORS[useGuideTheme().theme];
  return (
    <SetupSlate stage="centre" cue={{ mood: "busy", line: null }}>
      <View aria-live="polite" style={[styles.row, { gap: dp(12) }]}>
        <ProgressSpinner color={set.textPrimary} />
        <Text style={text.body}>{LAUNCH_TEXT.checking}</Text>
      </View>
    </SetupSlate>
  );
};

/** The server could not be asked: the plain-language error (Fire's error table), Retry and, unless `onChangeServer` is null, Change server. */
export const LaunchUnavailable = ({
  error,
  onRetry,
  onChangeServer,
}: {
  readonly error: MediaServerError;
  readonly onRetry: () => void;
  /** Null when Family Mode keeps the sign-in out of reach. */
  readonly onChangeServer: (() => void) | null;
}) => {
  const copy = copyFor(error);
  const layout = useSetupLayout();
  return (
    <SetupScaffold cue={launchCue("Unavailable")}>
      <StepHeadline headline={LAUNCH_TEXT.unavailable} step={null} />
      <ProblemLine
        message={copy.message}
        details={copy.details}
        testID="launch-error-panel"
      />
      <View style={layout.buttonRow}>
        <SetupButton
          label={SERVER_TEXT.retry}
          hint="Checks your server again"
          onPress={onRetry}
          preferred
          testID="launch-retry"
        />
        {onChangeServer !== null && (
          <SetupButton
            label={LAUNCH_TEXT.changeServer}
            onPress={onChangeServer}
            testID="launch-change-server"
          />
        )}
      </View>
    </SetupScaffold>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
});
