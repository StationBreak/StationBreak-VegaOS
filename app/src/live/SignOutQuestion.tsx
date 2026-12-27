import React, { useEffect, useMemo, useRef, useState } from "react";
import { addBackListener } from "../stan/openingGate";
import {
  AccessibilityInfo,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { KeyHintRow } from "../layout/KeyHintRow";
import { backHint, okHint } from "../layout/keyHints";
import { Text } from "../layout/Text";
import { guideProse, guideText } from "../layout/typography";
import { oneLine } from "./oneLine";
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
// Also the Fire's "Signed in to <server>" line (the server's name, never its address), its "Something went wrong. Try again." step and its
// "server couldn't be told" step (`NotRevoked`): the note and the answers go, the status line says so, and Select or Back (hint "Go on") leaves.
// Its spoken opening is Fire's root description (`SignOutScreen`), announced.

/** The Fire's `settings_signed_out_not_revoked`, without its "Press Select to go on". */
const SIGN_OUT_NOT_TOLD =
  "Signed out on this TV, but the server couldn't be told. Remove this TV in the server's dashboard.";

const ANSWERS = { stay: "Stay signed in", signOut: "Sign out" } as const;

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
  /** The sign-out ran but the server could not be told (Fire `NotRevoked`): the question says so, and Select or Back calls `onGoOn`. */
  readonly notTold?: boolean;
  /** Select or Back in the not-told step: leave. Called at most once. */
  readonly onGoOn?: () => void;
  /** The clock of the quiet window; tests pass their own. */
  readonly now?: () => number;
}

export function SignOutQuestion({
  onStay,
  onSignOut,
  serverName,
  keys,
  notTold = false,
  onGoOn,
  now = monotonicMs,
}: SignOutQuestionProps) {
  const clock = useRef(now);
  clock.current = now;
  const state = useRef<QuestionState>(openQuestion(clock.current()));
  const [focus, setFocus] = useState(state.current.focus);
  const [busy, setBusy] = useState(false);
  // The last sign-out threw: the question asks again and says so until the next key (Fire `failed`).
  const [failed, setFailed] = useState(false);
  // How many times the question has asked (1 on open, +1 each time a failed sign-out has it ask again): each asking is spoken once.
  const [asked, setAsked] = useState(1);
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
  const goOn = useRef(onGoOn);
  goOn.current = onGoOn;
  const wentOn = useRef(false);
  const press = (key: QuestionKey) => {
    if (notTold) {
      // Fire `NotRevoked`: Select and Back go on, once; nothing else does anything.
      if ((key === "select" || key === "back") && !wentOn.current) {
        wentOn.current = true;
        goOn.current?.();
      }
      return;
    }
    const result = pressQuestion(state.current, key, clock.current());
    // Fire's answers are real focused buttons, so each move is read; ours are drawn, so it is said.
    if (result.state.focus !== state.current.focus) {
      AccessibilityInfo.announceForAccessibility(ANSWERS[result.state.focus]);
    }
    state.current = result.state;
    setFocus(result.state.focus);
    // The note goes with the next key, whichever it is.
    setFailed(false);
    if (result.answer === "stay") stay.current();
    else if (result.answer === "signOut") {
      const started = out.current();
      if (started === "started") setBusy(true);
      else if (started === "threw") {
        // Asks again, on Stay signed in (the safe answer), and says something went wrong.
        state.current = openQuestion(clock.current());
        setFocus(state.current.focus);
        setFailed(true);
        setAsked((n) => n + 1);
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
    const sub = addBackListener(() => {
      pressRef.current("back");
      return true;
    });
    return () => sub.remove();
  }, []);

  // Fire's root description, spoken on each asking (it opens, or asks again after a failure): the question, the note and the answer under the
  // D-pad. Announced, not put on the panel: `accessible` there would group the answers and hide their own roles and selected state, which
  // are what is read once the viewer moves (Fire's description is the focused answer alone then).
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(
      "Sign out? You'll need to sign in again on this TV. Stay signed in",
    );
  }, [asked]);
  return (
    <View style={styles.panel}>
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
      {!notTold && (
        <Text style={styles.body}>
          You'll need to sign in again on this TV.
        </Text>
      )}
      {notTold && (
        <Text style={styles.body} aria-live="polite">
          {`${SIGN_OUT_NOT_TOLD} Press Select to go on.`}
        </Text>
      )}
      {failed && !busy && (
        <Text style={styles.body} aria-live="polite">
          Something went wrong. Try again.
        </Text>
      )}
      {busy && !notTold ? (
        <Text style={styles.body} aria-live="polite">
          Signing out…
        </Text>
      ) : null}
      {/* The answers stay while it runs, as the Fire's do (its Busy step keeps them and only drops the hint row). */}
      {!notTold && (
        <View style={styles.answers}>
          <Text
            role="button"
            aria-selected={focus === "stay"}
            style={[styles.answer, focus === "stay" && styles.focused]}
          >
            {ANSWERS.stay}
          </Text>
          <Text
            role="button"
            aria-selected={focus === "signOut"}
            style={[styles.answer, focus === "signOut" && styles.focused]}
          >
            {ANSWERS.signOut}
          </Text>
        </View>
      )}
      {(!busy || notTold) && (
        <View style={styles.hints}>
          <KeyHintRow pairs={notTold ? GO_ON_HINTS : HINTS} />
        </View>
      )}
    </View>
  );
}

// What the keys do while it asks (Fire `signOutHint`, Asking): OK chooses, Back stays.
const HINTS = [okHint("Choose"), backHint("Stay signed in")];

// What the keys do once the server could not be told (Fire `signOutHint`, NotRevoked): both go on.
const GO_ON_HINTS = [okHint("Go on"), backHint("Go on")];

// Sized like the guide: written for a 1920-wide screen and scaled by the real width (layout/designScale.ts).
function stylesFor(width: number, insets: Insets, colors: GuideColors) {
  const s = scaleFor(width);
  return StyleSheet.create({
    panel: {
      position: "absolute",
      left: 0,
      top: 0,
      bottom: 0,
      ...leftPanelStyle(s, insets, colors),
      backgroundColor: colors.sheet,
    },
    // Fire's `SheetMeasures`: title 24 sp, body 16, caption 14 (the "Signed in to" line), and every text 10 dp in (`RowTextPadding`), so
    // the lines and the answers' words share one left edge.
    title: {
      color: colors.textPrimary,
      fontSize: s(48),
      lineHeight: s(48),
      paddingHorizontal: s(20),
      ...guideText("600"),
    },
    note: {
      color: colors.textSecondary,
      ...guideProse(s(28)),
      marginTop: s(16),
      paddingHorizontal: s(20),
    },
    body: {
      color: colors.textSecondary,
      ...guideProse(s(32)),
      marginTop: s(16),
      paddingHorizontal: s(20),
    },
    answers: { marginTop: s(16), gap: s(8) },
    answer: {
      color: colors.textPrimary,
      ...oneLine(s(32)),
      ...guideText("500"),
      // Fire `Answer`: 36 dp high and 10 dp in, less the ring, which takes room here as it does not in Compose.
      paddingVertical: s(14),
      paddingHorizontal: s(14),
      borderWidth: s(6),
      borderColor: "transparent",
      borderRadius: s(8),
    },
    // Fire `panelFocus`: a 3 dp ring and no fill.
    focused: { borderColor: colors.focusFill },
    hints: { marginTop: "auto", paddingLeft: s(20) },
  });
}
