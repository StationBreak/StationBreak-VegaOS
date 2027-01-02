// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { addBackListener } from "../stan/openingGate";
import React, { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { StatusLine } from "../setup/ProgressSpinner";
import { SetupButton, StepHeadline, useSetupLayout } from "../setup/SetupFrame";
import { SetupSlate } from "../setup/SetupSlate";
import { signedInCue } from "../stan/stanCues";

// "Signed in as", reached by Back from the library picker (the Fire app's `SignedInScreen`, feature/onboarding). The words are
// Fire's (`signed_in_*` in feature/onboarding strings.xml). Continue has the focus and the cream edge: it is the choice that changes nothing. Back is
// Continue (the picker is beneath this screen). Only Switch user signs out. The headline is "Signed in as <name>" after a password
// sign-in, else (Quick Connect, a restored session) "Signed in to <server>", else "Signed in". The name is never stored or logged.

export const SIGNED_IN_TEXT = {
  as: (name: string) => `Signed in as ${name}`,
  to: (server: string) => `Signed in to ${server}`,
  plain: "Signed in",
  continue: "Continue",
  switchUser: "Switch user",
  switching: "Signing out…",
} as const;

export interface SignedInScreenProps {
  /** The server's name (never its address); untrusted text, so whitespace is collapsed. None or blank: the plain line. */
  readonly serverName: string | null;
  /** The name typed at sign-in; untrusted like the server's. None: the server line. */
  readonly userName?: string | null;
  /** Continue, and Back: back to the picker. */
  readonly onContinue: () => void;
  /** Switch user: the caller signs out and shows sign-in. Called at most once. */
  readonly onSwitchUser: () => void;
}

export const SignedInScreen = ({
  serverName,
  userName,
  onContinue,
  onSwitchUser,
}: SignedInScreenProps) => {
  const layout = useSetupLayout();
  const [switching, setSwitching] = useState(false);
  // Fire: Continue does nothing while the sign-out runs (the screen is about to be replaced), and a repeat of Switch user is ignored.
  const switchingRef = useRef(false);
  const cont = () => {
    if (!switchingRef.current) onContinue();
  };
  const contRef = useRef(cont);
  contRef.current = cont;
  useEffect(() => {
    const sub = addBackListener(() => {
      contRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);
  const oneLine = (text?: string | null) =>
    text?.replace(/\s+/g, " ").trim() ?? "";
  const user = oneLine(userName);
  const server = oneLine(serverName);
  return (
    <SetupSlate stage="corner" cue={signedInCue}>
      <StepHeadline
        headline={
          user !== ""
            ? SIGNED_IN_TEXT.as(user)
            : server !== ""
              ? SIGNED_IN_TEXT.to(server)
              : SIGNED_IN_TEXT.plain
        }
        step={null}
      />
      <View style={layout.buttonRow}>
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
      {switching && <StatusLine text={SIGNED_IN_TEXT.switching} />}
    </SetupSlate>
  );
};
