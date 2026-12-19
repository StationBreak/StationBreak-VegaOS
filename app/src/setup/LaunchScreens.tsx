// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, View } from "react-native";
import type { MediaServerError } from "@stationbreak/core";
import { launchCue } from "../stan/stanCues";
import { copyFor } from "./errorCopy";
import {
  BodyText,
  ProblemLine,
  SetupButton,
  SetupScaffold,
  StepHeadline,
} from "./SetupFrame";
import { LAUNCH_TEXT, SERVER_TEXT } from "./setupText";

// The launch screens (the Fire app's `LaunchScreen`): a plain line while the stored setup is checked, and the stored server that could not
// be asked, with the error and Retry (focused) beside Change server. Both sit in the setup frame, with no "StationBreak" title above
// them. Fire's spinner beside the line is not here (Vega has no spinner yet).

/** "Checking your server…", centred on the whole screen with no Stan, as Fire's `Progress`. */
export const LaunchChecking = () => (
  <SetupScaffold cue={launchCue("Routing")} fullWidth>
    <View aria-live="polite">
      <BodyText>{LAUNCH_TEXT.checking}</BodyText>
    </View>
  </SetupScaffold>
);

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
  return (
    <SetupScaffold cue={launchCue("Unavailable")}>
      <StepHeadline headline={LAUNCH_TEXT.unavailable} step={null} />
      <ProblemLine
        message={copy.message}
        details={copy.details}
        testID="launch-error-panel"
      />
      <View style={styles.row}>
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
            hint="Goes to sign-in with the server address filled in"
            onPress={onChangeServer}
            testID="launch-change-server"
          />
        )}
      </View>
    </SetupScaffold>
  );
};

const styles = StyleSheet.create({ row: { flexDirection: "row", gap: 24 } });
