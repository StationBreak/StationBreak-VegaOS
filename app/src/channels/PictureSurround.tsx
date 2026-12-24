// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The page colour above, right of and under the live picture's place (Fire's `pictureHole`), so the picture shows
// only through the hole. What is left of the hole is the caller's to paint: its content column goes there.

import React from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { pictureRect } from "../layout/pictureRect";
import { useSafeInsets } from "../layout/ScreenFitContext";

export function PictureSurround({ color }: { readonly color: string }) {
  const { width } = useWindowDimensions();
  const hole = pictureRect(width, useSafeInsets());
  const ground = [styles.ground, { left: hole.left, backgroundColor: color }];
  return (
    <>
      <View style={[...ground, { top: 0, right: 0, height: hole.top }]} />
      <View
        style={[
          ...ground,
          {
            left: hole.left + hole.width,
            top: hole.top,
            right: 0,
            height: hole.height,
          },
        ]}
      />
      <View
        style={[
          ...ground,
          { top: hole.top + hole.height, right: 0, bottom: 0 },
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({ ground: { position: "absolute" } });
