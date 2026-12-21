// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, View } from "react-native";
import { Text } from "../layout/Text";
import { guideText } from "../layout/typography";
import { LOGO_PLATE } from "../layout/guideTheme";
import { logoBox } from "./logoBox";

// The panel's title block (Fire `PanelTitle`, GuidePanelTitle.kt): one fixed-height block whether it holds the text title or the logo that stands
// for it, content left-aligned and centred vertically, so nothing below it moves when one takes the place of the other. A logo there when the
// programme is first shown is simply there; one that arrives later fades in over `LOGO_FADE_MS` as the text fades out. The parent keys this by the
// programme. The title stays the picture's name for a screen reader.

/** How long the text title and the logo cross-fade when the logo arrives for a programme already on show (Fire `LOGO_FADE_MS`). */
export const LOGO_FADE_MS = 120;

/** The block's height in design pixels: Fire's 46 dp at this panel's scale (its 24 sp title is 56 here). */
export const TITLE_BLOCK_HEIGHT = 107;

/** The size an image says it has (React Native's `onLoad`), or null when it says none. */
interface Natural {
  readonly width: number;
  readonly height: number;
}

export function PanelTitle({
  title,
  logo,
  plated,
  s,
  color,
  fontSize,
}: {
  readonly title: string;
  /** The logo's picture source, or null for the text title. */
  readonly logo: string | null;
  /** Whether the logo sits on a dark plate (the Light theme). */
  readonly plated: boolean;
  readonly s: (px: number) => number;
  readonly color: string;
  readonly fontSize: number;
}) {
  const reveal = useRef(new Animated.Value(logo === null ? 0 : 1)).current;
  const [width, setWidth] = useState<number | null>(null);
  const [natural, setNatural] = useState<Natural | null>(null);
  const has = logo !== null;
  useEffect(() => {
    const fade = Animated.timing(reveal, {
      toValue: has ? 1 : 0,
      duration: LOGO_FADE_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [has, reveal]);
  const box =
    logo !== null && width !== null && natural !== null
      ? logoBox(natural, width, s(TITLE_BLOCK_HEIGHT), plated ? s(12) : 0)
      : null;
  return (
    <View
      style={{ height: s(TITLE_BLOCK_HEIGHT), justifyContent: "center" }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityLabel={title}
    >
      <Animated.View
        style={{
          opacity: reveal.interpolate({
            inputRange: [0, 1],
            outputRange: [1, 0],
          }),
        }}
        importantForAccessibility={has ? "no-hide-descendants" : "auto"}
      >
        <Text
          numberOfLines={1}
          style={{ fontSize, ...guideText("800"), color }}
        >
          {title}
        </Text>
      </Animated.View>
      {logo !== null && (
        <Animated.View
          testID="panel-logo"
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            opacity: box === null ? 0 : reveal,
            ...(plated && box !== null
              ? {
                  backgroundColor: LOGO_PLATE,
                  borderRadius: s(4),
                  padding: s(12),
                }
              : {}),
          }}
        >
          <Image
            source={{ uri: logo }}
            accessible={false}
            resizeMode="contain"
            onLoad={(e) => {
              const { width: w, height: h } = e.nativeEvent.source;
              setNatural(w > 0 && h > 0 ? { width: w, height: h } : null);
            }}
            style={
              box === null
                ? { width: 1, height: 1 }
                : { width: box.width, height: box.height }
            }
          />
        </Animated.View>
      )}
    </View>
  );
}
