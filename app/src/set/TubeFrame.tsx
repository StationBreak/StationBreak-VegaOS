// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The picture tube of "The set" (Fire core/ui TubeFrame.kt at cf592f27, SPEC 3.1). The PNG masters of Fire's frames are used: Vega's
// Image lists WebP but says nothing about its lossless or alpha forms. Nothing draws one yet.
import React from "react";
import { Image, StyleSheet, useWindowDimensions, View } from "react-native";
import { DESIGN_WIDTH } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { SET_COLORS } from "../layout/setTheme";
import {
  TUBES,
  tubeBounds,
  tubeImageSize,
  type TubeKind,
} from "./tubeGeometry";

export const TUBE_IMAGES = {
  guide: {
    dark: {
      frame: require("../../assets/set/tube/tube_guide_night.png"),
      bezel: require("../../assets/set/tube/tube_guide_night_bezel.png"),
      glass: require("../../assets/set/tube/tube_guide_night_glass.png"),
    },
    light: {
      frame: require("../../assets/set/tube/tube_guide_day.png"),
      bezel: require("../../assets/set/tube/tube_guide_day_bezel.png"),
      glass: require("../../assets/set/tube/tube_guide_day_glass.png"),
    },
  },
  slate: {
    dark: {
      frame: require("../../assets/set/tube/tube_slate_night.png"),
      bezel: require("../../assets/set/tube/tube_slate_night_bezel.png"),
      glass: require("../../assets/set/tube/tube_slate_night_glass.png"),
    },
    light: {
      frame: require("../../assets/set/tube/tube_slate_day.png"),
      bezel: require("../../assets/set/tube/tube_slate_day_bezel.png"),
      glass: require("../../assets/set/tube/tube_slate_day_glass.png"),
    },
  },
} as const;

/**
 * `children` fill the opening's bounding box and the moulding is drawn over them, which masks the corners; the frame's shadow spills
 * outside the tube's own box. With `video`, the children are a video surface: no ground behind it, and the bezel and glass are
 * drawn over it as separate layers.
 */
export function TubeFrame({
  kind,
  video = false,
  children,
}: {
  readonly kind: TubeKind;
  readonly video?: boolean;
  readonly children?: React.ReactNode;
}) {
  const { theme } = useGuideTheme();
  const { width } = useWindowDimensions();
  const k = width / DESIGN_WIDTH;
  const tube = TUBES[kind];
  const bounds = tubeBounds(tube);
  const image = tubeImageSize(tube);
  const art = TUBE_IMAGES[kind][theme];
  return (
    <View style={{ width: tube.outerWidth * k, height: tube.outerHeight * k }}>
      <View
        style={[
          styles.opening,
          {
            left: bounds.left * k,
            top: bounds.top * k,
            width: bounds.width * k,
            height: bounds.height * k,
            backgroundColor: video ? undefined : SET_COLORS[theme].tubeGlass,
          },
        ]}
      >
        {children}
      </View>
      {(video ? [art.bezel, art.glass] : [art.frame]).map((source, i) => (
        <Image
          key={i}
          source={source}
          resizeMode="stretch"
          aria-hidden={true}
          style={[
            styles.frame,
            {
              left: -tube.shadowPad * k,
              top: -tube.shadowPad * k,
              width: image.width * k,
              height: image.height * k,
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  opening: { position: "absolute", overflow: "hidden" },
  frame: { position: "absolute" },
});
