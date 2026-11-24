import React, { useEffect, useRef, useState } from "react";
import { BackHandler, StyleSheet, Text, View } from "react-native";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { monotonicMs } from "../signin/SignInScreen";
import {
  openQuestion,
  pressQuestion,
  type QuestionKey,
  type QuestionState,
} from "./signOutAnswer";

// The question whether to sign out of this TV, drawn over the guide (Fire: `SignOutDestination`, #336). Its words are the
// Fire's, verbatim (feature/settings and core/ui strings.xml at the pinned commit): "Sign out?", "You'll need to sign in
// again on this TV.", "Stay signed in", "Sign out", "Signing out…", and the hint row "OK Choose", "Back Stay signed in". The
// focus starts on "Stay signed in"; Up and Down move; Select chooses; Back stays. What a key does is `signOutAnswer.ts`.
// Not ported: the Fire's "Signed in to <server>" line, and its "server couldn't be told" and "Something went wrong" steps (the
// sign-out here returns nothing to show: see the PR).

const KEYS: Readonly<Record<string, QuestionKey>> = {
  up: "up",
  down: "down",
  select: "select",
};

export interface SignOutQuestionProps {
  /** Back, or Select on "Stay signed in": close the question. Called at most once. */
  readonly onStay: () => void;
  /** Select on "Sign out", after the quiet window. Called at most once. */
  readonly onSignOut: () => void;
  /** The clock of the quiet window; tests pass their own. */
  readonly now?: () => number;
}

export function SignOutQuestion({
  onStay,
  onSignOut,
  now = monotonicMs,
}: SignOutQuestionProps) {
  const clock = useRef(now);
  clock.current = now;
  const state = useRef<QuestionState>(openQuestion(clock.current()));
  const [focus, setFocus] = useState(state.current.focus);
  const [busy, setBusy] = useState(false);
  const stay = useRef(onStay);
  stay.current = onStay;
  const out = useRef(onSignOut);
  out.current = onSignOut;

  const press = (key: QuestionKey) => {
    const result = pressQuestion(state.current, key, clock.current());
    state.current = result.state;
    setFocus(result.state.focus);
    if (result.answer === "stay") stay.current();
    else if (result.answer === "signOut") {
      setBusy(true);
      out.current();
    }
  };

  // Only a press counts, not the release (eventKeyAction 1).
  useTVEventHandler((event) => {
    const key = KEYS[event.eventType];
    if (key !== undefined && event.eventKeyAction !== 1) press(key);
  });
  // Registered after the guide's, so it is asked first; it always consumes Back (a Back while signing out does nothing).
  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      pressRef.current("back");
      return true;
    });
    return () => sub.remove();
  }, []);

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Sign out?</Text>
      <Text style={styles.note}>You'll need to sign in again on this TV.</Text>
      {busy ? (
        <Text style={styles.note}>Signing out…</Text>
      ) : (
        <View style={styles.answers}>
          <Text style={[styles.answer, focus === "stay" && styles.focused]}>
            Stay signed in
          </Text>
          <Text style={[styles.answer, focus === "signOut" && styles.focused]}>
            Sign out
          </Text>
        </View>
      )}
      {!busy && (
        <View style={styles.hints}>
          <Text style={styles.hint}>OK Choose</Text>
          <Text style={styles.hint}>Back Stay signed in</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 640,
    padding: 48,
    backgroundColor: "rgba(8, 10, 18, 0.96)",
  },
  title: { color: "#FFFFFF", fontSize: 44, fontWeight: "700" },
  note: { color: "#C9CDD6", fontSize: 28, marginTop: 16 },
  answers: { marginTop: 32 },
  answer: {
    color: "#FFFFFF",
    fontSize: 32,
    fontWeight: "600",
    paddingVertical: 14,
    paddingHorizontal: 20,
    marginTop: 8,
    borderWidth: 3,
    borderColor: "transparent",
    borderRadius: 8,
  },
  focused: {
    borderColor: "#FFFFFF",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  hints: { marginTop: "auto" },
  hint: { color: "#C9CDD6", fontSize: 24, marginTop: 6 },
});
