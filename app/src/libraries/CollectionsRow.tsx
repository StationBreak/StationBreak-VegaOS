// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "../layout/Text";
import type { GuideColors } from "../layout/guideTheme";
import { useSetupType } from "../layout/useSetupType";
import { useThemedStyles } from "../layout/useThemedStyles";
import { SetupRow } from "../setup/SetupFrame";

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
  const type = useSetupType();
  return (
    <>
      <SetupRow
        role="switch"
        label={COLLECTIONS_TEXT.label}
        checked={props.on}
        hint="Turns collections on or off"
        onPress={props.onPress}
        testID="libraries-collections"
      >
        <View style={styles.texts}>
          <Text style={[styles.label, type.body]}>
            {COLLECTIONS_TEXT.label}
          </Text>
          <Text style={[styles.body, type.detail]}>
            {COLLECTIONS_TEXT.body}
          </Text>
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
      </SetupRow>
      {props.tomorrow && (
        <Text style={[styles.tomorrow, type.detail]} aria-live="polite">
          {COLLECTIONS_TEXT.tomorrow}
        </Text>
      )}
    </>
  );
};

const THUMB = Math.round(TRACK_H * 0.6);
const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    texts: { flex: 1, gap: 2 },
    label: { color: c.textPrimary },
    body: { color: c.textSecondary },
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
    tomorrow: { color: c.textSecondary },
  });
