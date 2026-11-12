import React, { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { SignInInput, SignInOutcome } from "../session";

// The sign-in screen: server address, user name, password, a Sign in button, an error line and a "Use demo data" button.
// Made for a D-pad remote: every control takes focus and shows it with a white border; Select on a field opens the
// on-screen keyboard. Plain TV styling, as in App.tsx. Nothing here is stored: the typed password lives in this
// component's state until the attempt ends, and the token is not seen here at all.

export interface SignInScreenProps {
  readonly onSignIn: (input: SignInInput) => Promise<SignInOutcome>;
  /** Keeps the synthetic path alive: no server, no sign-in. */
  readonly onDemo: () => void;
}

export const SignInScreen = ({ onSignIn, onDemo }: SignInScreenProps) => {
  const [address, setAddress] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmCleartext, setConfirmCleartext] = useState(false);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await onSignIn({
        address,
        username,
        password,
        confirmCleartext,
      });
      if (outcome.ok) {
        // The screen goes away; do not keep the password a moment longer.
        setPassword("");
        return;
      }
      setError(outcome.message);
      // The next press is the user's yes to an unencrypted connection, for this address only.
      setConfirmCleartext(outcome.needsCleartextConfirmation);
    } finally {
      setBusy(false);
    }
  };

  const changeAddress = (text: string) => {
    setAddress(text);
    setConfirmCleartext(false);
  };

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>StationBreak</Text>
      <Text style={styles.text}>Sign in to your Jellyfin server</Text>
      <Field
        label="Server address"
        value={address}
        onChangeText={changeAddress}
        placeholder="https://jellyfin.example or 192.168.1.20:8096"
        preferred
        keyboardType="url"
      />
      <Field
        label="User name"
        value={username}
        onChangeText={setUsername}
        placeholder="User name"
      />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        placeholder="Password"
        secure
      />
      <Text style={styles.error} aria-live="polite">
        {error ?? " "}
      </Text>
      <View style={styles.buttons}>
        <Button
          label={
            busy
              ? "Signing in..."
              : confirmCleartext
                ? "Sign in without encryption"
                : "Sign in"
          }
          hint="Signs in to the server"
          onPress={() => {
            submit().catch(() => undefined);
          }}
        />
        <Button
          label="Use demo data"
          hint="Shows a made-up library, with no server"
          onPress={onDemo}
        />
      </View>
    </View>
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
        secureTextEntry={props.secure === true}
        keyboardType={props.keyboardType ?? "default"}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        hasTVPreferredFocus={props.preferred === true}
        onFocus={() => setFocused(true)}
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
      onPress={props.onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.button, focused && styles.focused]}
    >
      <Text style={styles.buttonText}>{props.label}</Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#101418", padding: 48 },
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
  error: { color: "#ff8080", fontSize: 24, marginVertical: 12, maxWidth: 900 },
  buttons: { flexDirection: "row" },
  button: {
    paddingVertical: 12,
    paddingHorizontal: 28,
    marginRight: 24,
    backgroundColor: "#1b232c",
    borderWidth: 3,
    borderColor: "transparent",
  },
  buttonText: { color: "#ffffff", fontSize: 26 },
});
