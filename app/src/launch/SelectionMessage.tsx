// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Action } from "../layout/Action";
import type { GuideColors } from "../layout/guideTheme";
import { useScreenPadding } from "../layout/ScreenFitContext";
import { Text } from "../layout/Text";
import { useThemedStyles } from "../layout/useThemedStyles";
import { StationCard } from "../live/StationCard";
import { NO_LIBRARIES_SPEC } from "../live/stationCards";

/** The two screens a stored library choice can lead to besides the picker (`Screen` kinds `selectionGone` and `selectionUnreadable`). */
export type SelectionMessageKind =
  /** The libraries that were chosen are gone from the server (Fire's NoLibraries card). */
  | "gone"
  /** The server lists no library at all. */
  | "noneListed"
  /** The stored choice could not be read. */
  | "unreadable";

export const SelectionMessage = (props: {
  readonly kind: SelectionMessageKind;
  readonly serverName: string;
  /** Opens the picker (Retry on `noneListed`; OK and Back on `gone`), or reads the stored choice again (Retry on `unreadable`). */
  readonly onRetry: () => void;
  /** Signs out and returns to sign-in. */
  readonly onBack: () => void;
}) => {
  const styles = useThemedStyles(stylesFor);
  const pad = useScreenPadding();
  // Fire's NoLibraries card. Its Back-then-Menu path has no guide to open here, so OK and Back go straight to the picker.
  if (props.kind === "gone") {
    return (
      <View style={styles.screen}>
        <StationCard spec={NO_LIBRARIES_SPEC} bannerShown={false} />
        <Pressable
          role="button"
          aria-label="Choose libraries"
          hasTVPreferredFocus
          onPress={props.onRetry}
          style={StyleSheet.absoluteFill}
        />
      </View>
    );
  }
  const noneListed = props.kind === "noneListed";
  return (
    <View style={[styles.screen, pad]}>
      <Text style={styles.title}>StationBreak</Text>
      <Text style={styles.error}>
        {noneListed
          ? `This server has no libraries StationBreak can use. Add a movie or TV library in ${props.serverName}, then choose Retry.`
          : "Couldn’t read your saved libraries on this TV. Choose Retry to try again."}
      </Text>
      <Action
        label="Retry"
        hint={
          noneListed
            ? "Shows the libraries on this server"
            : "Reads your saved libraries again"
        }
        onPress={props.onRetry}
        preferred
      />
      <Action
        label="Back"
        hint="Signs out and returns to sign-in"
        onPress={props.onBack}
      />
    </View>
  );
};

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.page },
    title: { color: c.textPrimary, fontSize: 40 },
    error: { color: c.error, fontSize: 24, marginVertical: 16 },
  });
