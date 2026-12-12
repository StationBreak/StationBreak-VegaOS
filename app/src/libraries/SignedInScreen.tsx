// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, StyleSheet, View } from "react-native";
import { Text } from "../layout/Text";
import { guideText } from "../layout/typography";
import { useScreenPadding } from "../layout/ScreenFitContext";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import { StanCorner } from "../stan/StanHost";
import { signedInCue } from "../stan/stanCues";

// "Signed in as", reached by Back from the library picker (the Fire app's `SignedInScreen`, feature/onboarding). The words are
// Fire's (`signed_in_*` in feature/onboarding strings.xml). Continue has the focus: it is the choice that changes nothing. Back is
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
  const pad = useScreenPadding();
  const styles = useThemedStyles(stylesFor);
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
    <View style={[styles.screen, pad]}>
      <Text style={styles.title}>StationBreak</Text>
      <Text style={styles.heading} numberOfLines={2} ellipsizeMode="tail">
        {name === "" ? SIGNED_IN_TEXT.plain : SIGNED_IN_TEXT.to(name)}
      </Text>
      <View style={styles.buttons}>
        <Button
          label={SIGNED_IN_TEXT.continue}
          hint="Goes back to choosing your libraries"
          onPress={cont}
          preferred
        />
        <Button
          label={SIGNED_IN_TEXT.switchUser}
          hint="Signs out so someone else can sign in"
          onPress={() => {
            if (switchingRef.current) return;
            switchingRef.current = true;
            setSwitching(true);
            onSwitchUser();
          }}
        />
      </View>
      {switching && (
        <Text style={styles.text} aria-live="polite">
          {SIGNED_IN_TEXT.switching}
        </Text>
      )}
      <StanCorner cue={signedInCue} />
    </View>
  );
};

const Button = (props: {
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
      aria-label={props.label}
      accessibilityHint={props.hint}
      onPress={props.onPress}
      hasTVPreferredFocus={props.preferred === true}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.button, focused && styles.focused]}
    >
      <Text style={styles.buttonText}>{props.label}</Text>
    </Pressable>
  );
};

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.page },
    title: { color: c.textPrimary, fontSize: 40, ...guideText("bold") },
    heading: { color: c.textPrimary, fontSize: 32, marginVertical: 12 },
    text: { color: c.textSecondary, fontSize: 24, marginVertical: 12 },
    buttons: { flexDirection: "row", alignItems: "flex-start" },
    button: {
      paddingVertical: 12,
      paddingHorizontal: 28,
      marginRight: 16,
      marginBottom: 16,
      backgroundColor: c.card,
      borderWidth: 3,
      borderColor: "transparent",
    },
    buttonText: { color: c.textPrimary, fontSize: 26 },
    // A ring marks the focus, not only a colour.
    focused: { borderColor: c.focusFill, backgroundColor: c.page },
  });
