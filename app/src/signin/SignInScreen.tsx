// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { addBackListener } from "../stan/openingGate";
import React, { useEffect, useRef, useState } from "react";
import type { MediaServerError } from "@stationbreak/core";
import { StyleSheet, TextInput, View } from "react-native";
import { trace } from "../debugTrace";
import { SET_COLORS } from "../layout/setTheme";
import { Text } from "../layout/Text";
import { useScaledStyles } from "../layout/useScaledStyles";
import type {
  QuickConnectRun,
  QuickConnectView,
  SignInAvailability,
  SignInInput,
  SignInOutcome,
} from "../session";
import { SpokenFocus } from "../layout/SpokenFocus";
import {
  BodyText,
  DetailText,
  NotEncryptedNotice,
  ProblemLine,
  SetupButton,
  SetupField,
  StepHeadline,
} from "../setup/SetupFrame";
import { SetupSlate } from "../setup/SetupSlate";
import { SPINNER_DELAY_MS, StatusLine } from "../setup/ProgressSpinner";
import { blankCopy, copyFor, copyForKind } from "../setup/errorCopy";
import type { ConnectedServer } from "../setup/ServerScreen";
import {
  QUICK_CONNECT_TEXT,
  REMOTE_APP_TIP,
  SERVER_TEXT,
  SIGNIN_TEXT,
} from "../setup/setupText";
import { signInCue, type SignInPhase } from "../stan/stanCues";
import type { DebugPreset } from "./debugPreset";
import { notKeptLine } from "./attempt";
import { QUICK_CONNECT_OFF } from "../session/sessionService";

// The sign-in step (the Fire app's `SignInScreen`), on the set's slate: "Sign in to <server>" held above what scrolls, Username,
// Password (with Show), Sign in, then Quick Connect.
// The server was found on the step before, so there is no address field here; its text goes with every attempt, and so does the
// viewer's yes to an unencrypted connection if the server step asked for one (the dialog's "Connect anyway"): it is bound to that
// address (`SessionService.signIn`), and a connection accepted that way shows "Not encrypted (http)" where the password is typed.
// Back is the step before (Edit address), or stops a Quick Connect that is waiting. Nothing is stored here: the typed password lives in
// this component's state until the attempt ends (a JS string cannot be zeroed, so it is dropped, not wiped), the token is not seen at all.
// Leaving the screen abandons a sign-in still in flight (Fire's `onLeave`), and a result that arrives after it is gone is ignored.
//
// What it offers follows what the client allows for the address (`availability`): the password form only where password sign-in is
// allowed, Quick Connect only where that is, and otherwise one line saying why not.

export interface SignInScreenProps {
  readonly server: ConnectedServer;
  readonly onSignIn: (input: SignInInput) => Promise<SignInOutcome>;
  /** Starts Quick Connect: shows the code through `onView`, signs in on approval. */
  readonly onQuickConnect: (
    input: Pick<SignInInput, "address" | "cleartextConfirmation">,
    onView: (view: QuickConnectView) => void,
  ) => QuickConnectRun;
  /** Which sign-ins the client allows for the address. */
  readonly availability: (address: string) => SignInAvailability;
  /** Back, and Edit address: the server step, with its address kept. */
  readonly onEditAddress: () => void;
  /** The screen is gone, however it was left: a sign-in still in flight is no longer wanted. */
  readonly onLeave: () => void;
  /** Debug builds only (App passes none in release): the synthetic path, no server, no sign-in. No button without it. */
  readonly onDemo?: () => void;
  /**
   * Debug builds only (`debugPresetOf` returns null otherwise): fills the fields for a throwaway test server when the server step's
   * address is the preset's own, so a device test needs no typing. It never presses anything.
   */
  readonly preset?: DebugPreset | null;
  /** One line shown above the form: why the stored session was refused at launch. */
  readonly notice?: string | null;
  /** The viewer typed or started an attempt: the notice is done with (Fire's `settled`). */
  readonly onNoticeDone?: () => void;
  /** "Step 2 of 3" above the headline: only in a flow started at Welcome. */
  readonly showStep: boolean;
}

/** What went wrong with an attempt, ready to show. */
interface Problem {
  readonly message: string;
  readonly details: string;
  /** A refused password (401 or 403) is typed again where it is; any other outcome offers Edit address. */
  readonly retypePassword: boolean;
  /** Focus goes to Password, not Edit address: see `problemOf`. */
  readonly focusPassword: boolean;
  /** Nothing was sent: the form was not filled in. */
  readonly invalid: boolean;
}

/** Likely to pass, so trying again is Sign in: focus stays on Password (Fire `focusesPassword`). The rest are about the address. */
const PASSING: ReadonlySet<string> = new Set([
  "Timeout",
  "NetworkUnreachable",
  "ServerError",
  "Unknown",
]);

/** The panel for an attempt the server or the network failed, Sign in's or Quick Connect's (Fire `fail`). */
const problemOf = (
  kind: string,
  copy: { readonly message: string; readonly details: string },
  passwordShown: boolean,
): Problem => {
  const retypePassword =
    kind === "HttpUnauthorized" || kind === "HttpForbidden";
  return {
    message: copy.message,
    details: copy.details,
    retypePassword,
    focusPassword: passwordShown && (retypePassword || PASSING.has(kind)),
    invalid: false,
  };
};

const quickOff = copyFor({ kind: "QuickConnectDisabled", causes: [] });

/** The details line of a Quick Connect that ended: Fire's `quick_connect_*_details`, or the table's for a server with it turned off. */
const quickEndDetails = (message: string): string | undefined =>
  message === QUICK_CONNECT_TEXT.expired
    ? QUICK_CONNECT_TEXT.expiredDetails
    : message === QUICK_CONNECT_TEXT.denied
      ? QUICK_CONNECT_TEXT.deniedDetails
      : message === quickOff.message || message === QUICK_CONNECT_OFF
        ? quickOff.details
        : undefined;

/** What a Quick Connect that ended says: Fire's error table for a server error (the sign-in's own line when Quick Connect is off over plain http), else Fire's outcome copy. */
const quickEndCopy = (view: {
  readonly message: string;
  readonly error?: MediaServerError;
}): { readonly message: string; readonly details: string | undefined } =>
  view.error !== undefined && view.message !== QUICK_CONNECT_OFF
    ? copyFor(view.error)
    : { message: view.message, details: quickEndDetails(view.message) };

/** The details line under the launch's refusal line (Fire's `SessionEnded` copy); other notices have none. */
const noticeDetails = (message: string): string | undefined =>
  [
    copyFor({ kind: "SessionExpired", causes: [] }),
    copyFor({ kind: "ServerMismatch", causes: [] }),
  ].find((copy) => copy.message === message)?.details;

export const SignInScreen = ({
  server,
  onSignIn,
  onQuickConnect,
  availability,
  onEditAddress,
  onLeave,
  onDemo,
  preset = null,
  notice = null,
  onNoticeDone,
  showStep,
}: SignInScreenProps) => {
  const styles = useScaledStyles(stylesFor);
  const presetHere = preset !== null && preset.address === server.address;
  const [username, setUsername] = useState(presetHere ? preset.username : "");
  const [password, setPassword] = useState(presetHere ? preset.password : "");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [quick, setQuick] = useState<QuickConnectView | null>(null);
  const quickRun = useRef<QuickConnectRun | null>(null);
  const passwordInput = useRef<TextInput>(null);
  const mounted = useRef(true);
  const leaveRef = useRef(onLeave);
  leaveRef.current = onLeave;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Leaving the screen stops a Quick Connect that is still waiting: nothing is sent on after that.
      quickRun.current?.cancel();
      leaveRef.current();
    };
  }, []);
  // Which field takes the focus when it is mounted, and how often it has been asked to take it again (a field that is there already is
  // mounted again, with a new key, so it takes the focus: Fire `FocusFollowsPhase`).
  const [focusOn, setFocusOn] = useState<
    "username" | "password" | "quickConnect" | null
  >("username");
  const [epoch, setEpoch] = useState(0);
  const refocus = (to: "username" | "password" | "quickConnect") => {
    setFocusOn(to);
    setEpoch((n) => n + 1);
  };
  const available = availability(server.address);
  const waitingForCode = quick !== null && quick.kind === "Code";

  const stopQuickConnect = () => {
    quickRun.current?.cancel();
    quickRun.current = null;
    setQuick(null);
  };

  // Cancel and Back stop a Quick Connect that is waiting, and the focus goes back to its button (Fire `focusTarget`).
  const cancelQuickConnect = () => {
    stopQuickConnect();
    refocus("quickConnect");
  };

  // Back stops a Quick Connect that is waiting; otherwise it is the step before.
  const backRef = useRef(() => undefined as void);
  backRef.current = waitingForCode ? cancelQuickConnect : onEditAddress;
  useEffect(() => {
    const sub = addBackListener(() => {
      backRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const fail = (
    kind: string,
    copy: { readonly message: string; readonly details: string },
  ) => {
    const next = problemOf(kind, copy, available.password);
    setProblem(next);
    // Otherwise Edit address takes the focus, which is there now.
    if (next.focusPassword) refocus("password");
    // A refusal with no password form offers no Edit address either.
    else if (next.retypePassword) refocus("quickConnect");
    else setFocusOn(null);
  };

  // Typing is the viewer's own move: it clears what the last attempt said (Fire `settled`).
  const settle = () => {
    onNoticeDone?.();
    setProblem(null);
    if (quick?.kind === "Ended") setQuick(null);
  };

  const startQuickConnect = () => {
    // One attempt at a time, as Fire's `onQuickConnect` (a sign-in in flight is not interrupted by a press).
    if (busy || quickRun.current !== null) return;
    onNoticeDone?.();
    // No password stays typed beside a Quick Connect press.
    setPassword("");
    setProblem(null);
    trace("quickconnect:start");
    const run = onQuickConnect(
      { address: server.address, cleartextConfirmation: server.cleartext },
      (view) => {
        if (quickRun.current !== run) return;
        setQuick(view);
        if (
          view.kind === "Ended" &&
          view.error !== undefined &&
          view.error.kind !== "QuickConnectDisabled"
        ) {
          // A server or network failure is the same panel as a sign-in's.
          quickRun.current = null;
          setQuick(null);
          fail(view.error.kind, copyFor(view.error));
        } else if (view.kind === "Ended") {
          quickRun.current = null;
          // A server with Quick Connect off sends the viewer to the password; any other end back to its button (Fire `focusTarget`).
          refocus(
            quickEndCopy(view).details === quickOff.details
              ? "password"
              : "quickConnect",
          );
        }
        if (view.kind === "SignedIn") setSignedIn(true);
      },
    );
    quickRun.current = run;
    setQuick({ kind: "Code", code: "" });
  };

  const submit = async () => {
    if (busy || !available.password) return;
    onNoticeDone?.();
    if (username.trim() === "") {
      // What a Quick Connect ended with goes too: this is the one thing to say now (Fire `InvalidInput`).
      stopQuickConnect();
      setProblem({
        ...blankCopy(SIGNIN_TEXT.blankUsername),
        retypePassword: true,
        focusPassword: false,
        invalid: true,
      });
      refocus("username");
      return;
    }
    // One sign-in path at a time: a Quick Connect still waiting is stopped, not left polling.
    stopQuickConnect();
    setBusy(true);
    setProblem(null);
    trace("signin:start");
    // The password leaves the field before the request starts (Fire `onSignIn`), on every outcome: it is a JS string, which cannot be
    // zeroed, so it is not kept longer than needed.
    setPassword("");
    let outcome: SignInOutcome | null = null;
    try {
      outcome = await onSignIn({
        address: server.address,
        // A keyboard's trailing space is not part of the name (Fire `onSignIn` trims it).
        username: username.trim(),
        password,
        cleartextConfirmation: server.cleartext,
      });
    } catch (thrown) {
      // No detail: a thrown value could hold something that must not be shown (the debug trace names its class only).
      trace(
        "signin:thrown-screen",
        thrown instanceof Error ? thrown.name.toLowerCase() : typeof thrown,
      );
      outcome = null;
    }
    // The screen may be gone (signed in, Back): nothing to update, and nothing of it is kept.
    if (!mounted.current) return;
    trace(
      "signin:outcome",
      outcome === null
        ? "none"
        : outcome.ok
          ? "ok"
          : outcome.kind.toLowerCase(),
    );
    setBusy(false);
    if (outcome !== null && outcome.ok) {
      setSignedIn(true);
      return;
    }
    if (outcome === null) fail("Unknown", copyForKind("Unknown", ""));
    else fail(outcome.kind, copyForKind(outcome.kind, outcome.message));
  };

  // Stan's step: what the screen is doing, in Fire's `SignInPhase` names.
  const phase: SignInPhase = signedIn
    ? "SignedIn"
    : busy
      ? "SigningIn"
      : waitingForCode
        ? "QuickConnect"
        : quick?.kind === "Ended"
          ? quickEndCopy(quick).details === quickOff.details
            ? "QuickConnectDisabled"
            : "QuickConnectEnded"
          : problem !== null
            ? problem.invalid
              ? "InvalidInput"
              : "Failed"
            : notice !== null
              ? "SessionEnded"
              : "Idle";
  const cue = signInCue(phase);

  if (waitingForCode) {
    return (
      <SetupSlate
        stage="corner"
        cue={cue}
        // Quick Connect is a side trip, not a step.
        pinned={
          <StepHeadline headline={QUICK_CONNECT_TEXT.headline} step={null} />
        }
      >
        {server.cleartext !== undefined && (
          <NotEncryptedNotice text={SERVER_TEXT.notEncrypted} />
        )}
        <BodyText>{QUICK_CONNECT_TEXT.instructions}</BodyText>
        {quick.code === "" ? (
          <BodyText muted>{QUICK_CONNECT_TEXT.gettingCode}</BodyText>
        ) : (
          <>
            <Text
              style={styles.code}
              aria-label={`Quick Connect code ${quick.code.split("").join(" ")}`}
              aria-live="polite"
              testID="quick-connect-code"
            >
              {quick.code}
            </Text>
            <StatusLine text={QUICK_CONNECT_TEXT.waiting} muted />
          </>
        )}
        <SetupButton
          label={QUICK_CONNECT_TEXT.cancel}
          onPress={cancelQuickConnect}
          preferred
          testID="quick-connect-cancel"
        />
      </SetupSlate>
    );
  }

  const notKept = notKeptLine(server.cleartext);
  const quickEnd = quick?.kind === "Ended" ? quickEndCopy(quick) : null;
  return (
    <SetupSlate
      stage="corner"
      cue={cue}
      pinned={
        <StepHeadline
          headline={SIGNIN_TEXT.headline(server.name)}
          step={showStep ? 2 : null}
        />
      }
    >
      {server.cleartext !== undefined && (
        <NotEncryptedNotice text={SERVER_TEXT.notEncrypted} />
      )}
      {notKept !== null && <DetailText>{notKept}</DetailText>}
      {/* Said once signed in (Fire `SignedInStatus`, a polite live region). */}
      <SpokenFocus words={signedIn ? SIGNIN_TEXT.signedIn : ""} />
      {signedIn ? (
        <BodyText>{SIGNIN_TEXT.signedIn}</BodyText>
      ) : (
        <>
          {/* What the last attempt said, or why the session ended, takes the help's place above the fields: below the buttons it is
              off screen with the focus on Password (Fire draws it below; this form's buttons are stacked, so it is taller). */}
          {problem !== null && !problem.invalid ? (
            <View style={styles.panel} testID="signin-error-panel">
              <ProblemLine
                message={problem.message}
                details={problem.details}
              />
              {!problem.retypePassword && (
                <SetupButton
                  label={SERVER_TEXT.editAddress}
                  onPress={onEditAddress}
                  preferred={!problem.focusPassword}
                  testID="signin-edit-address"
                />
              )}
            </View>
          ) : quickEnd !== null ? (
            <ProblemLine
              message={quickEnd.message}
              details={quickEnd.details}
            />
          ) : notice !== null ? (
            <ProblemLine message={notice} details={noticeDetails(notice)} />
          ) : (
            <>
              <BodyText muted>{SIGNIN_TEXT.help}</BodyText>
              <BodyText muted>{REMOTE_APP_TIP}</BodyText>
            </>
          )}
          {available.password && (
            <>
              <SetupField
                key={`username-${epoch}`}
                label={SIGNIN_TEXT.username}
                hint={SIGNIN_TEXT.usernameHint}
                value={username}
                onChangeText={(text) => {
                  if (text === username) return;
                  settle();
                  setUsername(text);
                }}
                onSubmit={() => passwordInput.current?.focus()}
                preferred={focusOn === "username"}
                editable={!busy}
                testID="signin-username"
                error={problem?.invalid === true ? problem.message : undefined}
              />
              {problem?.invalid === true && (
                // Under the field, the sentence alone (Fire `FieldError`).
                <ProblemLine message={problem.message} />
              )}
              <View style={styles.passwordRow}>
                <View style={styles.passwordField}>
                  <SetupField
                    key={`password-${epoch}`}
                    label={SIGNIN_TEXT.password}
                    hint={SIGNIN_TEXT.passwordHint}
                    value={password}
                    inputRef={passwordInput}
                    onChangeText={(text) => {
                      if (text === password) return;
                      settle();
                      setPassword(text);
                    }}
                    onSubmit={() => {
                      submit().catch(() => undefined);
                    }}
                    preferred={focusOn === "password" && epoch > 0}
                    secure={!showPassword}
                    returnKey="done"
                    editable={!busy}
                    testID="signin-password"
                  />
                </View>
                <SetupButton
                  label={showPassword ? SIGNIN_TEXT.hide : SIGNIN_TEXT.show}
                  // Read as "Show password" / "Hide password", as Fire.
                  spoken={
                    showPassword
                      ? SIGNIN_TEXT.hideDescription
                      : SIGNIN_TEXT.showDescription
                  }
                  onPress={() => setShowPassword((on) => !on)}
                  testID="signin-show-password"
                />
              </View>
            </>
          )}
          {available.unavailableReason !== null && (
            <BodyText>{available.unavailableReason}</BodyText>
          )}
          {/* One above the other: Down from Password reaches Sign in first, then Quick Connect (a row let the D-pad's nearest-control
              rule skip Sign in on a Fire TV stick). */}
          <View style={styles.buttons}>
            {available.password && (
              <SetupButton
                label={SIGNIN_TEXT.signIn}
                hint="Signs in to the server"
                onPress={() => {
                  submit().catch(() => undefined);
                }}
                emphasis
                testID="signin-submit"
              />
            )}
            {available.quickConnect && (
              <SetupButton
                key={`quick-${epoch}`}
                label={SIGNIN_TEXT.quickConnect}
                hint="Shows a code to approve from a device that is signed in"
                onPress={startQuickConnect}
                preferred={focusOn === "quickConnect"}
                testID="signin-quick-connect"
              />
            )}
            {onDemo !== undefined && (
              <SetupButton
                label="Use demo data"
                hint="Shows a made-up library, with no server"
                onPress={onDemo}
                testID="signin-demo"
              />
            )}
          </View>
          {busy && (
            <StatusLine
              text={SIGNIN_TEXT.signingIn}
              delayMs={SPINNER_DELAY_MS}
              testID="signin-signing-in"
            />
          )}
        </>
      )}
    </SetupSlate>
  );
};

// Fire sets the Quick Connect code in large type, mono, bold, spaced, in the set's text colour.
const stylesFor = (_: unknown, dp: (n: number) => number) =>
  StyleSheet.create({
    code: {
      color: SET_COLORS.dark.textPrimary,
      fontSize: dp(72),
      letterSpacing: dp(8),
      fontFamily: "SpaceMono-Bold",
    },
    passwordRow: { flexDirection: "row", alignItems: "center", gap: dp(20) },
    passwordField: { flex: 1 },
    buttons: { flexDirection: "column", alignItems: "flex-start", gap: dp(16) },
    panel: { gap: dp(24) },
  });
