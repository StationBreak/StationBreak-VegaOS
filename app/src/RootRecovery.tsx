// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useState } from "react";
import {
  BackHandler,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { errorClass, trace } from "./debugTrace";
import { scaleFor } from "./layout/designScale";
import { GUIDE_COLORS } from "./layout/guideTheme";
import { Text } from "./layout/Text";
import { guideProse } from "./layout/typography";

// The last net under the whole app (`index.js`): a render error that nothing nearer caught (launch, sign-in, libraries, first sync,
// the guide) would unmount the tree and leave a black screen. It puts up a card instead: Try again mounts the app afresh, Back
// leaves. Live TV recovers by itself before this is reached (live/liveRecovery.tsx). The card draws with nothing of the app's own
// state (no theme, screen fit or Stan), any of which may be what threw.

interface State {
  /** Counts the mounts: a new key mounts the app afresh. */
  readonly run: number;
  readonly down: boolean;
}

export class RootRecovery extends React.Component<
  { readonly children: React.ReactNode },
  State
> {
  state: State = { run: 0, down: false };

  static getDerivedStateFromError(): Partial<State> {
    return { down: true };
  }

  componentDidCatch(error: unknown): void {
    // The class name only: a message may hold an address, a token or a name.
    trace("app:crash", errorClass(error));
  }

  private retry = (): void => {
    this.setState((s) => ({ run: s.run + 1, down: false }));
  };

  render(): React.ReactNode {
    if (this.state.down) return <CrashCard onRetry={this.retry} />;
    return (
      <React.Fragment key={this.state.run}>
        {this.props.children}
      </React.Fragment>
    );
  }
}

function CrashCard({ onRetry }: { readonly onRetry: () => void }) {
  const { width } = useWindowDimensions();
  const styles = stylesFor(width);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, []);
  return (
    <View style={styles.page} testID="root-recovery">
      <Text style={styles.headline} aria-live="assertive">
        Something went wrong.
      </Text>
      <Text style={styles.body}>Try again, or press Back to close.</Text>
      <Pressable
        role="button"
        aria-label="Try again"
        accessibilityHint="Starts the app's screens again"
        testID="root-retry"
        hasTVPreferredFocus
        onPress={onRetry}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.button, focused && styles.buttonFocused]}
      >
        <Text style={[styles.body, focused && styles.textFocused]}>
          Try again
        </Text>
      </Pressable>
    </View>
  );
}

function stylesFor(width: number) {
  const s = scaleFor(width);
  const colors = GUIDE_COLORS.dark;
  return StyleSheet.create({
    // Inside the TV's safe area: a twentieth of the width on every side.
    page: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: s(32),
      padding: s(96),
      backgroundColor: colors.page,
    },
    headline: { color: colors.textPrimary, ...guideProse(s(48), "600") },
    body: { color: colors.textPrimary, ...guideProse(s(32)) },
    button: {
      paddingHorizontal: s(40),
      paddingVertical: s(16),
      borderRadius: s(12),
      borderWidth: s(2),
      borderColor: colors.line,
    },
    buttonFocused: {
      backgroundColor: colors.focusFill,
      borderColor: colors.focusFill,
    },
    textFocused: { color: colors.focusText },
  });
}
