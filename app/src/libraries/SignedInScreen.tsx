// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useRef, useState } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import {
  BodyText,
  SetupButton,
  SetupScaffold,
  StepHeadline,
} from "../setup/SetupFrame";
import { signedInCue } from "../stan/stanCues";

// "Signed in as", reached by Back from the library picker (the Fire app's `SignedInScreen`, feature/onboarding). The words are
// Fire's (`signed_in_*` in feature/onboarding strings.xml). Continue has the focus and the cream edge: it is the choice that changes nothing. Back is
// Continue (the picker is beneath this screen). Only Switch user signs out. Vega keeps no username, so the headline is Fire's
// server line ("Signed in to <server>", what Fire shows after Quick Connect or a restored session), else "Signed in".

export const SIGNED_IN_TEXT = {
  to: (server: string) => `Signed in to ${server}`,
  plain: "Signed in",
  continue: "Continue",
  switchUser: "Switch user",
  switching: "Signing out…",
} as const;

export interface SignedInScreenProps {
  /** The server's name (never its address); untrusted text, so whitespace is collapsed. None or blank: the plain line. */
  readonly serverName: string | null;
  /** Continue, and Back: back to the picker. */
  readonly onContinue: () => void;
  /** Switch user: the caller signs out and shows sign-in. Called at most once. */
  readonly onSwitchUser: () => void;
}

export const SignedInScreen = ({
  serverName,
  onContinue,
  onSwitchUser,
}: SignedInScreenProps) => {
  const [switching, setSwitching] = useState(false);
  // Fire: Continue does nothing while the sign-out runs (the screen is about to be replaced), and a repeat of Switch user is ignored.
  const switchingRef = useRef(false);
  const cont = () => {
    if (!switchingRef.current) onContinue();
  };
  const contRef = useRef(cont);
  contRef.current = cont;
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      contRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);
  const name = serverName?.replace(/\s+/g, " ").trim() ?? "";
  return (
    <SetupScaffold cue={signedInCue}>
      <StepHeadline
        headline={name === "" ? SIGNED_IN_TEXT.plain : SIGNED_IN_TEXT.to(name)}
        step={null}
      />
      <View style={styles.buttons}>
        <SetupButton
          label={SIGNED_IN_TEXT.continue}
          hint="Goes back to choosing your libraries"
          onPress={cont}
          emphasis
          preferred
          testID="signed-in-continue"
        />
        <SetupButton
          label={SIGNED_IN_TEXT.switchUser}
          hint="Signs out so someone else can sign in"
          onPress={() => {
            if (switchingRef.current) return;
            switchingRef.current = true;
            setSwitching(true);
            onSwitchUser();
          }}
          testID="signed-in-switch-user"
        />
      </View>
      {switching && (
        <View aria-live="polite">
          <BodyText>{SIGNED_IN_TEXT.switching}</BodyText>
        </View>
      )}
    </SetupScaffold>
  );
};

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", gap: 24 },
});
