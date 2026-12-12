// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "../layout/Text";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";

// The "Use my collections" switch row above Continue (Fire `CollectionsRow`): the label and what collections are on the left, a drawn
// switch on the right, and "Takes effect tomorrow." under it when the viewer changed it on an account that already has a lineup. The words
// are Fire's `libraries_collections_*`.

export const COLLECTIONS_TEXT = {
  label: "Use my collections",
  body: "Collections are groups of movies or shows you've made on your server. StationBreak can turn them into channels. Not sure? Leave this on.",
  tomorrow: "Takes effect tomorrow.",
} as const;

const TRACK_W = 64;
const TRACK_H = 36;

export const CollectionsRow = (props: {
  readonly on: boolean;
  readonly tomorrow: boolean;
  readonly onPress: () => void;
}) => {
  const styles = useThemedStyles(stylesFor);
  const [focused, setFocused] = useState(false);
  return (
    <>
      <Pressable
        role="switch"
        aria-label={COLLECTIONS_TEXT.label}
        aria-checked={props.on}
        accessibilityHint="Turns collections on or off"
        onPress={props.onPress}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.row, focused && styles.focused]}
      >
        <View style={styles.texts}>
          <Text style={styles.label}>{COLLECTIONS_TEXT.label}</Text>
          <Text style={styles.body}>{COLLECTIONS_TEXT.body}</Text>
        </View>
        <View
          style={[styles.track, props.on && styles.trackOn]}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
        >
          <View
            style={[styles.thumb, props.on ? styles.thumbOn : styles.thumbOff]}
          />
        </View>
      </Pressable>
      {props.tomorrow && (
        <Text style={styles.tomorrow} aria-live="polite">
          {COLLECTIONS_TEXT.tomorrow}
        </Text>
      )}
    </>
  );
};

const THUMB = Math.round(TRACK_H * 0.6);
const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    row: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 72,
      paddingVertical: 10,
      paddingHorizontal: 16,
      marginBottom: 8,
      maxWidth: 900,
      backgroundColor: c.card,
      borderWidth: 3,
      borderColor: "transparent",
    },
    texts: { flex: 1, marginRight: 20 },
    label: { color: c.textPrimary, fontSize: 26 },
    body: { color: c.textSecondary, fontSize: 20, marginTop: 2 },
    track: {
      width: TRACK_W,
      height: TRACK_H,
      borderRadius: TRACK_H / 2,
      borderWidth: 3,
      borderColor: c.textPrimary,
      backgroundColor: "transparent",
      justifyContent: "center",
    },
    trackOn: { backgroundColor: c.focusFill },
    // The thumb sits at the left end when off and the right end when on, inside the track's border.
    thumb: {
      position: "absolute",
      width: THUMB,
      height: THUMB,
      borderRadius: THUMB / 2,
      top: (TRACK_H - 6 - THUMB) / 2,
    },
    thumbOff: {
      left: (TRACK_H - 6 - THUMB) / 2,
      backgroundColor: c.textPrimary,
    },
    thumbOn: {
      right: (TRACK_H - 6 - THUMB) / 2,
      backgroundColor: c.focusText,
    },
    tomorrow: {
      color: c.textSecondary,
      fontSize: 20,
      marginBottom: 12,
      maxWidth: 900,
    },
    // A ring marks the focus, not only a colour.
    focused: { borderColor: c.focusFill, backgroundColor: c.page },
  });
