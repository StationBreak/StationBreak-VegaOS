import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { monotonicMs } from "../input/quietGate";
import { scaleFor } from "../layout/designScale";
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
  /**
   * Select on "Sign out", after the quiet window. Called at most once. True when a sign-out started; false when none did
   * (none is possible, or one is already running): the question then falls back to Stay, never stuck on "Signing out…".
   */
  readonly onSignOut: () => boolean;
  /**
   * The live screen's door for the remote's presses (the one place that listens to the remote, so which listener the platform calls first
   * never matters): the question sets it while it is up and clears it when it goes. The screen passes presses only, never releases.
   */
  readonly keys: React.MutableRefObject<((eventType: string) => void) | null>;
  /** The clock of the quiet window; tests pass their own. */
  readonly now?: () => number;
}

export function SignOutQuestion({
  onStay,
  onSignOut,
  keys,
  now = monotonicMs,
}: SignOutQuestionProps) {
  const clock = useRef(now);
  clock.current = now;
  const state = useRef<QuestionState>(openQuestion(clock.current()));
  const [focus, setFocus] = useState(state.current.focus);
  const [busy, setBusy] = useState(false);
  const { width } = useWindowDimensions();
  const styles = useMemo(() => stylesFor(width), [width]);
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
      if (out.current()) setBusy(true);
      else stay.current();
    }
  };

  // Always consumes Back (a Back while signing out does nothing). Which handler is asked first does not matter: the guide
  // returns false while it is disabled, so Back reaches this one whichever registered last.
  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => {
    keys.current = (eventType) => {
      const key = KEYS[eventType];
      if (key !== undefined) pressRef.current(key);
    };
    return () => {
      keys.current = null;
    };
  }, [keys]);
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

// Sized like the guide: written for a 1920-wide screen and scaled by the real width (layout/designScale.ts).
function stylesFor(width: number) {
  const s = scaleFor(width);
  return StyleSheet.create({
    panel: {
      position: "absolute",
      left: 0,
      top: 0,
      bottom: 0,
      width: s(640),
      padding: s(48),
      backgroundColor: "rgba(8, 10, 18, 0.96)",
    },
    title: { color: "#FFFFFF", fontSize: s(44), fontWeight: "700" },
    note: { color: "#C9CDD6", fontSize: s(28), marginTop: s(16) },
    answers: { marginTop: s(32) },
    answer: {
      color: "#FFFFFF",
      fontSize: s(32),
      fontWeight: "600",
      paddingVertical: s(14),
      paddingHorizontal: s(20),
      marginTop: s(8),
      borderWidth: s(3),
      borderColor: "transparent",
      borderRadius: s(8),
    },
    focused: {
      borderColor: "#FFFFFF",
      backgroundColor: "rgba(255,255,255,0.14)",
    },
    hints: { marginTop: "auto" },
    hint: { color: "#C9CDD6", fontSize: s(24), marginTop: s(6) },
  });
}
