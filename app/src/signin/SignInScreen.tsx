import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type DebugPreset, presetRefill } from "./debugPreset";
import { trace } from "../debugTrace";

// A fixed on-screen label as a trace word ("Sign in" -> "sign-in"). Only the screen's own labels pass through it.
const slug = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 34);
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import type {
  CleartextPending,
  QuickConnectRun,
  QuickConnectView,
  SignInAvailability,
  SignInInput,
  SignInOutcome,
} from "../session";
import {
  confirmationToSend,
  needsPasswordAgain,
  PASSWORD_AGAIN,
  passwordFormShown,
  settle,
  type PendingYes,
} from "./attempt";

// The sign-in screen: server address, user name, password, a Sign in button, an error line and a "Use demo data" button.
// Made for a D-pad remote: every control takes focus and shows it with a white border; Select on a field opens the
// on-screen keyboard. Plain TV styling, as in App.tsx. Nothing here is stored: the typed password lives in this
// component's state until the attempt ends (a pending plain-http yes included: it is typed again with the yes) (a JS string cannot be zeroed, so it is dropped, not wiped), and the token is not
// seen here at all. A plain-http yes is bound to the address text it was asked about (`attempt.ts`); fields cannot be
// edited while an attempt runs; a result that arrives after the screen is gone is ignored.
//
// What it offers follows what the client allows for the typed address (`availability`): the password fields and button
// only where password sign-in is allowed, Quick Connect only where that is, and otherwise one line saying why not. In a
// debug build a marker says the debug-only allowances are on (issue #46).

export interface SignInScreenProps {
  readonly onSignIn: (input: SignInInput) => Promise<SignInOutcome>;
  /** Keeps the synthetic path alive: no server, no sign-in. */
  readonly onDemo: () => void;
  /** Which sign-ins the client allows for the address typed so far. */
  readonly availability: (address: string) => SignInAvailability;
  /** Starts Quick Connect: shows the code through `onView`, signs in on approval. */
  readonly onQuickConnect: (
    input: {
      readonly address: string;
      readonly cleartextConfirmation?: CleartextPending;
    },
    onView: (view: QuickConnectView) => void,
  ) => QuickConnectRun;
  /**
   * Debug builds only (`debugPresetOf` returns null otherwise): fills the fields for a throwaway test server, and fills the
   * password again when the plain-http yes is asked for, so a device test needs no typing. It never presses anything.
   */
  readonly preset?: DebugPreset | null;
  /** The clock the "not encrypted" press window is measured on (tests pass a fake). Default: [monotonicMs]. */
  readonly now?: () => number;
  /**
   * The last signed-in server's address, filled into the field (the Fire app opens sign-in with its stored server). Read on
   * MOUNT only: a later change of this prop does not touch what the viewer has typed.
   */
  readonly initialAddress?: string | null;
  /** One line shown above the form: why the stored session was refused at launch. */
  readonly notice?: string | null;
}

/**
 * How long after the "not encrypted" question appears a press of the relabelled button is ignored. The button the viewer just
 * pressed turns into "...without encryption" in the same place, so a remote double-tap or a key held down would give the yes
 * before the notice could be read.
 */
export const YES_ARM_MS = 750;

/**
 * Milliseconds from `performance.now()` where it exists, else `Date.now()`. What React Native's own setup does (read in
 * `react-native` 0.83, `Libraries/Core/setUpPerformance.js` and `src/private/webapis/performance/internals/Utilities.js`):
 * `performance.now` is the native `NativePerformance.now` when that module exists, else `global.nativePerformanceNow`, else
 * `Date.now`. So having `performance.now` does NOT prove a clock that cannot jump; whether it is one on a Vega stick is not
 * measured (a pending stick check). A difference that comes out negative is never read as "open" (see `yesStillArming`); a
 * FORWARD jump of a wall-clock fallback cannot be detected and is a documented residual.
 */
export function monotonicMs(): number {
  const p = (globalThis as { performance?: { now?: () => number } })
    .performance;
  return typeof p?.now === "function" ? p.now() : Date.now();
}

/** The press window of one "not encrypted" question: `forPending` is the question it belongs to, `at` when it was shown or last pressed. */
export interface YesStamp {
  readonly forPending: PendingYes | null;
  readonly at: number;
}

/**
 * Whether a press of the relabelled button is still inside the window of `question`, and the stamp to keep. Never open when
 * there is no question, or when the stamp belongs to another question (or none): that is ARMING, and it takes this question's
 * stamp. An ignored press restarts the window. A press that gets through uses the yes up: the stamp is cleared, so a second
 * press before the state change commits (a key repeat) is arming, and the yes counts once. RESIDUAL, comment only: a handler
 * from a render held uncommitted for longer than the window could still see an old stamp for its own question.
 */
export function yesGate(
  stamp: YesStamp,
  question: PendingYes | null,
  t: number,
): { arming: boolean; stamp: YesStamp } {
  if (question === null) return { arming: true, stamp };
  if (stamp.forPending !== question) {
    return { arming: true, stamp: { forPending: question, at: t } };
  }
  const quiet = t - stamp.at;
  // The clock went backwards: the window starts again, it is never read as open.
  if (quiet < 0 || quiet < YES_ARM_MS) {
    return { arming: true, stamp: { forPending: question, at: t } };
  }
  return { arming: false, stamp: { forPending: null, at: t } };
}

export const SignInScreen = ({
  onSignIn,
  onDemo,
  availability,
  onQuickConnect,
  preset = null,
  initialAddress = null,
  notice = null,
  now = monotonicMs,
}: SignInScreenProps) => {
  const [address, setAddress] = useState(
    preset?.address ?? initialAddress ?? "",
  );
  const [username, setUsername] = useState(preset?.username ?? "");
  const [password, setPassword] = useState(preset?.password ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPendingState] = useState<PendingYes | null>(null);
  // The press window of the "not encrypted" question, per QUESTION: `forPending` is the question the stamp belongs to, `at` is
  // when it was shown or last pressed through. A press of the relabelled button needs `YES_ARM_MS` of quiet after `at`, and
  // every ignored press restarts it, so a held key never reaches the yes. A question with NO stamp of its own (the update
  // landed but the stamp has not, or an older question's stamp is still there) is ARMING, never open.
  const yesStamp = useRef<YesStamp>({ forPending: null, at: 0 });
  const nowRef = useRef(now);
  nowRef.current = now;
  const setPending = (next: PendingYes | null) => {
    // Stamped here, synchronously with the state that shows the question, not later in an effect.
    if (next !== null)
      yesStamp.current = { forPending: next, at: nowRef.current() };
    setPendingState(next);
  };
  // Re-stamped when the question has committed to the screen (only ever later, never earlier).
  useLayoutEffect(() => {
    if (pending !== null) {
      yesStamp.current = { forPending: pending, at: nowRef.current() };
    }
  }, [pending]);
  const yesStillArming = (question: PendingYes | null): boolean => {
    const gate = yesGate(yesStamp.current, question, nowRef.current());
    yesStamp.current = gate.stamp;
    return gate.arming;
  };
  const addressNow = useRef(address);
  addressNow.current = address;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [quick, setQuick] = useState<QuickConnectView | null>(null);
  const quickRun = useRef<QuickConnectRun | null>(null);
  // Quick Connect is the primary way in (no on-screen keyboard on the stick): the typed form is folded away until asked for.
  const [formAsked, setFormAsked] = useState(false);
  const [quickDisabled, setQuickDisabled] = useState(false);
  const available = availability(address);
  const formShown = passwordFormShown({
    passwordAvailable: available.password,
    quickConnectAvailable: available.quickConnect,
    asked: formAsked,
    quickConnectDisabled: quickDisabled,
  });
  const yes = confirmationToSend(address, pending);

  const stopQuickConnect = () => {
    quickRun.current?.cancel();
    quickRun.current = null;
    setQuick(null);
  };
  // Leaving the screen stops a Quick Connect that is still waiting: nothing is sent on after that.
  useEffect(() => () => quickRun.current?.cancel(), []);

  const startQuickConnect = () => {
    if (quickRun.current !== null) return;
    // The yes, if one was asked for this very address text, goes with this attempt and is not kept.
    const sayYes = confirmationToSend(address, pending);
    // No password stays typed beside a Quick Connect press, ignored or not.
    setPassword("");
    if (sayYes !== undefined && yesStillArming(pending)) return;
    setError(null);
    // And no password confirmation stays armed beside it.
    setPending(null);
    trace("quickconnect:start");
    const typed = address;
    const run = onQuickConnect(
      { address: typed, cleartextConfirmation: sayYes },
      (view) => {
        if (quickRun.current !== run) return;
        setQuick(view);
        if (view.kind === "Ended") {
          quickRun.current = null;
          setError(view.message);
          if (view.disabled === true) setQuickDisabled(true);
          // Over plain http the next press is the user's yes, for this address text only.
          setPending(
            view.cleartext === undefined
              ? null
              : { typed, cleartext: view.cleartext },
          );
        }
      },
    );
    quickRun.current = run;
    setQuick({ kind: "Code", code: "" });
  };

  const submit = async () => {
    // The typed form is folded away until asked for: nothing signs in with it while it is hidden.
    if (busy || !formShown) return;
    if (yes !== undefined && yesStillArming(pending)) return;
    // One sign-in path at a time: a Quick Connect still waiting is stopped, not left polling.
    stopQuickConnect();
    // The password was dropped when the yes was asked for; it is typed again with the yes.
    if (needsPasswordAgain(yes, password)) {
      setError(PASSWORD_AGAIN);
      return;
    }
    setBusy(true);
    setError(null);
    trace("signin:start");
    const typed = address;
    let outcome: SignInOutcome | null = null;
    try {
      outcome = await onSignIn({
        address: typed,
        username,
        password,
        cleartextConfirmation: confirmationToSend(typed, pending),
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
    const settled = settle(typed, addressNow.current, outcome);
    trace(
      "signin:result",
      settled.pending !== null
        ? "yes-asked"
        : settled.error === ""
          ? "ok"
          : "error",
    );
    setError(settled.error === "" ? null : settled.error);
    // The next press is the user's yes to an unencrypted connection, for the address shown, and for it only.
    setPending(settled.pending);
    // Dropped on every outcome, a pending yes included: it is typed again with the yes. A debug preset fills it again for
    // that yes only (same address, same user): never after a failure, so a wrong preset cannot retry by itself.
    setPassword(
      presetRefill(preset, settled.pending !== null, typed, username),
    );
    setBusy(false);
  };

  const changeAddress = (text: string) => {
    stopQuickConnect();
    setAddress(text);
    setPending(null);
    setPassword("");
    setQuickDisabled(false);
  };

  return (
    // Scrolls, so a focused control below the fold (the buttons, under the debug note) comes into view.
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>StationBreak</Text>
      <Text style={styles.text}>Sign in to your Jellyfin server</Text>
      {notice !== null && (
        <Text style={styles.text} aria-live="polite">
          {notice}
        </Text>
      )}
      <Field
        label="Server address"
        value={address}
        onChangeText={changeAddress}
        placeholder="For example, 192.168.1.20:8096 or media.example.com"
        preferred
        keyboardType="url"
        editable={!busy}
      />
      {formShown && (
        <>
          <Field
            label="Username"
            value={username}
            onChangeText={setUsername}
            placeholder="Your username"
            editable={!busy}
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="Your password"
            secure
            editable={!busy}
          />
        </>
      )}
      {available.unavailableReason !== null && (
        <Text style={styles.text}>{available.unavailableReason}</Text>
      )}
      {quick !== null && quick.kind === "Code" && (
        <Text style={styles.text} aria-live="polite">
          {quick.code === ""
            ? "Getting a code…"
            : `Sign in with Quick Connect. On another device signed in to this server, open Quick Connect in its settings and enter this code: ${quick.code}. Waiting for approval…`}
        </Text>
      )}
      {yes !== undefined && (
        <Text style={styles.text} aria-live="assertive">
          Not encrypted: what you send to {yes.label} would travel unprotected,
          your password or a Quick Connect approval included. To go on, choose
          Quick Connect without encryption, or type your password again and
          choose Sign in without encryption.
        </Text>
      )}
      <Text style={styles.error} aria-live="polite">
        {error ?? " "}
      </Text>
      <View style={styles.buttons}>
        {available.quickConnect &&
          (quick === null || quick.kind === "Ended" ? (
            <Button
              label={
                yes !== undefined
                  ? "Quick Connect without encryption"
                  : "Quick Connect"
              }
              hint="Shows a code to approve from a device that is signed in"
              onPress={startQuickConnect}
            />
          ) : (
            <Button
              label="Cancel"
              hint="Stops waiting for approval"
              onPress={stopQuickConnect}
            />
          ))}
        {available.password && !formShown && (
          <Button
            label="Use username and password"
            hint="Shows the username and password fields"
            onPress={() => setFormAsked(true)}
          />
        )}
        {formShown && (
          <Button
            label={
              busy
                ? "Signing in…"
                : yes !== undefined
                  ? "Sign in without encryption"
                  : "Sign in"
            }
            hint="Signs in to the server"
            onPress={() => {
              submit().catch(() => undefined);
            }}
          />
        )}
        <Button
          label="Use demo data"
          hint="Shows a made-up library, with no server"
          onPress={onDemo}
        />
      </View>
    </ScrollView>
  );
};

const Field = (props: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  secure?: boolean;
  preferred?: boolean;
  keyboardType?: "url" | "default";
  editable: boolean;
}) => {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>
      <TextInput
        aria-label={props.label}
        accessibilityHint="Select to type with the on-screen keyboard"
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor="#7b8794"
        editable={props.editable}
        secureTextEntry={props.secure === true}
        keyboardType={props.keyboardType ?? "default"}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        hasTVPreferredFocus={props.preferred === true}
        onFocus={() => {
          setFocused(true);
          trace("focus", `field-${slug(props.label)}`);
        }}
        onBlur={() => setFocused(false)}
        style={[styles.input, focused && styles.focused]}
      />
    </View>
  );
};

const Button = (props: {
  label: string;
  hint: string;
  onPress: () => void;
}) => {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      role="button"
      aria-label={props.label}
      accessibilityHint={props.hint}
      onPress={() => {
        trace("press", slug(props.label));
        props.onPress();
      }}
      onFocus={() => {
        setFocused(true);
        trace("focus", slug(props.label));
      }}
      onBlur={() => setFocused(false)}
      style={[styles.button, focused && styles.focused]}
    >
      <Text style={styles.buttonText}>{props.label}</Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#101418" },
  content: { padding: 48 },
  title: { color: "#ffffff", fontSize: 40, fontWeight: "bold" },
  text: { color: "#c8d0d8", fontSize: 24, marginVertical: 16 },
  field: { marginBottom: 12, maxWidth: 900 },
  label: { color: "#c8d0d8", fontSize: 22, marginBottom: 4 },
  input: {
    color: "#ffffff",
    fontSize: 26,
    paddingVertical: 8,
    paddingHorizontal: 16,
    backgroundColor: "#1b232c",
    borderWidth: 3,
    borderColor: "transparent",
  },
  focused: { borderColor: "#ffffff", backgroundColor: "#243040" },
  debug: { color: "#ffcc33", fontSize: 22, marginBottom: 12, maxWidth: 900 },
  error: { color: "#ff8080", fontSize: 24, marginVertical: 12, maxWidth: 900 },
  // One above the other: Down from Password reaches Sign in first, then Quick Connect, then the demo data (a row let the
  // D-pad's nearest-control rule skip Sign in on a Fire TV stick).
  buttons: { flexDirection: "column", alignItems: "flex-start" },
  button: {
    paddingVertical: 12,
    paddingHorizontal: 28,
    marginBottom: 16,
    backgroundColor: "#1b232c",
    borderWidth: 3,
    borderColor: "transparent",
  },
  buttonText: { color: "#ffffff", fontSize: 26 },
});
