// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet, View } from "react-native";
import { SET_COLORS } from "../layout/setTheme";
import { useScaledStyles } from "../layout/useScaledStyles";
import { BodyText, DetailText, SetupRow } from "../setup/SetupFrame";

// The "Use my collections" switch row under the libraries (Fire `CollectionsRow`): the label and what collections are on the left, a
// drawn switch on the right, and "Takes effect tomorrow." under it when the viewer changed it on an account that already has a lineup.
// The words are Fire's `libraries_collections_*`.

export const COLLECTIONS_TEXT = {
  label: "Use my collections",
  body: "Collections are groups of movies or shows you've made on your server. StationBreak can turn them into channels. Not sure? Leave this on.",
  tomorrow: "Takes effect tomorrow.",
} as const;

// Fire `TrackWidth`, `TrackSize`, in dp.
const TRACK_W = 52;
const TRACK_H = 28;

export const CollectionsRow = (props: {
  readonly on: boolean;
  readonly tomorrow: boolean;
  readonly onPress: () => void;
}) => {
  const styles = useScaledStyles(stylesFor);
  return (
    <>
      <SetupRow
        role="switch"
        // Read with what collections are, as Fire's merged row is.
        label={`${COLLECTIONS_TEXT.label}. ${COLLECTIONS_TEXT.body}`}
        checked={props.on}
        hint="Turns collections on or off"
        onPress={props.onPress}
        testID="libraries-collections"
      >
        <View style={styles.texts}>
          <BodyText>{COLLECTIONS_TEXT.label}</BodyText>
          <DetailText>{COLLECTIONS_TEXT.body}</DetailText>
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
        <View aria-live="polite">
          <DetailText>{COLLECTIONS_TEXT.tomorrow}</DetailText>
        </View>
      )}
    </>
  );
};

const THUMB = Math.round(TRACK_H * 0.6);
// Fire's `SwitchTrack`, in the set's night colours: the knob is cream on and off, the track jade when on.
const stylesFor = (_: unknown, dp: (n: number) => number) => {
  const set = SET_COLORS.dark;
  const thumbInset = dp((TRACK_H - 6 - THUMB) / 2);
  return StyleSheet.create({
    texts: { flex: 1, gap: dp(2) },
    track: {
      width: dp(TRACK_W),
      height: dp(TRACK_H),
      borderRadius: dp(TRACK_H / 2),
      borderWidth: dp(3),
      borderColor: set.textPrimary,
      backgroundColor: "transparent",
      justifyContent: "center",
    },
    trackOn: { backgroundColor: set.jade },
    // The thumb sits at the left end when off and the right end when on, inside the track's border.
    thumb: {
      position: "absolute",
      width: dp(THUMB),
      height: dp(THUMB),
      borderRadius: dp(THUMB / 2),
      top: thumbInset,
      backgroundColor: set.textPrimary,
    },
    thumbOff: { left: thumbInset },
    thumbOn: { right: thumbInset },
  });
};
