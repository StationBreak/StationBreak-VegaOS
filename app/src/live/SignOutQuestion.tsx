import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text } from "../layout/Text";
import { guideText } from "../layout/typography";
import { monotonicMs } from "../input/quietGate";
import { scaleFor } from "../layout/designScale";
import { leftPanelStyle } from "../layout/fitLayout";
import { useGuideColors } from "../layout/GuideThemeContext";
import type { GuideColors } from "../layout/guideTheme";
import { useSafeInsets } from "../layout/ScreenFitContext";
import type { Insets } from "../layout/screenFit";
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
// Also the Fire's "Signed in to <server>" line (the server's name, never its address) and its "Something went wrong. Try again." step. Its
// "server couldn't be told" step is the sign-in screen's notice here (the question has gone by then: `App.tsx` `leave` drops the holder, and with
// it the live screen, before the server answers). The panel's spoken description is the Fire's root one (`SignOutScreen`).

const KEYS: Readonly<Record<string, QuestionKey>> = {
  up: "up",
  down: "down",
  select: "select",
};

/**
 * How a Select on "Sign out" went: `started` (the sign-out runs; the question shows "Signing out…"), `none` (none is possible, or one is already
 * running: the question falls back to Stay), `threw` (its first step threw: the question asks again and says something went wrong, as the
 * Fire's does, `SignOutViewModel` `null -> SignOutState(failed = true)`).
 */
export type SignOutStart = "started" | "none" | "threw";

export interface SignOutQuestionProps {
  /** Back, or Select on "Stay signed in": close the question. Called at most once. */
  readonly onStay: () => void;
  /**
   * Select on "Sign out", after the quiet window. How it went (`SignOutStart`): the question never stays stuck on "Signing out…". Called once
   * per asking; after "threw" it can be called again, but only once the question has asked again (a fresh open: the focus on Stay signed in
   * and the quiet window re-armed from that moment).
   */
  readonly onSignOut: () => SignOutStart;
  /** The server's name (as the libraries screen shows it, never its address) for the "Signed in to" line; none or blank, no line. */
  readonly serverName?: string | null;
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
  serverName,
  keys,
  now = monotonicMs,
}: SignOutQuestionProps) {
  const clock = useRef(now);
  clock.current = now;
  const state = useRef<QuestionState>(openQuestion(clock.current()));
  const [focus, setFocus] = useState(state.current.focus);
  const [busy, setBusy] = useState(false);
  // The last sign-out threw: the question asks again and says so until the next key (Fire `failed`).
  const [failed, setFailed] = useState(false);
  // Whether the viewer has moved since it opened (Fire `moved`): only then is the spoken description the answer alone.
  const [moved, setMoved] = useState(false);
  const { width } = useWindowDimensions();
  const insets = useSafeInsets();
  const colors = useGuideColors();
  const styles = useMemo(
    () => stylesFor(width, insets, colors),
    [width, insets, colors],
  );
  const stay = useRef(onStay);
  stay.current = onStay;
  const out = useRef(onSignOut);
  out.current = onSignOut;

  // Untrusted text: whitespace (newlines included) collapsed to single spaces, trimmed, and drawn on at most two lines.
  const trimmed = serverName?.replace(/\s+/g, " ").trim() ?? "";
  const name = trimmed === "" ? null : trimmed;
  const press = (key: QuestionKey) => {
    const result = pressQuestion(state.current, key, clock.current());
    state.current = result.state;
    setFocus(result.state.focus);
    // The note goes with the next key, whichever it is.
    setFailed(false);
    if (key === "up" || key === "down") setMoved(true);
    if (result.answer === "stay") stay.current();
    else if (result.answer === "signOut") {
      const started = out.current();
      if (started === "started") setBusy(true);
      else if (started === "threw") {
        // Asks again, on Stay signed in (the safe answer), and says something went wrong.
        state.current = openQuestion(clock.current());
        setFocus(state.current.focus);
        setFailed(true);
        setMoved(false);
      } else stay.current();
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

  // Fire's root description: the question, the note and the answer under the D-pad until the viewer moves (a screen reader says all of it on
  // open), then the answer alone.
  const answer = focus === "stay" ? "Stay signed in" : "Sign out";
  const described = moved
    ? answer
    : `Sign out? You'll need to sign in again on this TV. ${answer}`;
  return (
    <View style={styles.panel} accessible aria-label={described}>
      <Text style={styles.title} role="heading">
        Sign out?
      </Text>
      {name !== null && (
        <Text
          style={styles.note}
          numberOfLines={2}
          ellipsizeMode="tail"
        >{`Signed in to ${name}`}</Text>
      )}
      <Text style={styles.note}>You'll need to sign in again on this TV.</Text>
      {failed && !busy && (
        <Text style={styles.note} aria-live="polite">
          Something went wrong. Try again.
        </Text>
      )}
      {busy ? (
        <Text style={styles.note} aria-live="polite">
          Signing out…
        </Text>
      ) : null}
      {/* The answers stay while it runs, as the Fire's do (its Busy step keeps them and only drops the hint row). */}
      <View style={styles.answers}>
        <Text
          role="button"
          aria-selected={focus === "stay"}
          style={[styles.answer, focus === "stay" && styles.focused]}
        >
          Stay signed in
        </Text>
        <Text
          role="button"
          aria-selected={focus === "signOut"}
          style={[styles.answer, focus === "signOut" && styles.focused]}
        >
          Sign out
        </Text>
      </View>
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
function stylesFor(width: number, insets: Insets, colors: GuideColors) {
  const s = scaleFor(width);
  return StyleSheet.create({
    panel: {
      position: "absolute",
      left: 0,
      top: 0,
      bottom: 0,
      ...leftPanelStyle(s, insets),
      backgroundColor: colors.sheet,
    },
    title: { color: colors.textPrimary, fontSize: s(44), ...guideText("700") },
    note: { color: colors.textSecondary, fontSize: s(28), marginTop: s(16) },
    answers: { marginTop: s(32) },
    answer: {
      color: colors.textPrimary,
      fontSize: s(32),
      ...guideText("600"),
      paddingVertical: s(14),
      paddingHorizontal: s(20),
      marginTop: s(8),
      borderWidth: s(3),
      borderColor: "transparent",
      borderRadius: s(8),
    },
    // A ring marks the focus, not only a colour.
    focused: { borderColor: colors.focusFill, backgroundColor: colors.page },
    hints: { marginTop: "auto" },
    hint: { color: colors.textSecondary, fontSize: s(24), marginTop: s(6) },
  });
}
