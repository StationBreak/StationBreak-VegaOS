// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Image, View } from "react-native";
import { trace, traceFields } from "../debugTrace";
import { Text } from "../layout/Text";
import { setFontFor } from "../layout/setType";
import { LOGO_PLATE } from "../layout/guideTheme";
import { logoBox } from "./logoBox";
import type { LogoPicture } from "./guideLogos";

// The panel's title block (Fire `PanelTitle`, GuidePanelTitle.kt): one fixed-height block whether it holds the text title or the logo that stands
// for it, content left-aligned and centred vertically, so nothing below it moves when one takes the place of the other. A logo there when the
// programme is first shown is simply there; one that arrives later fades in over `LOGO_FADE_MS` as the text fades out. The parent keys this by the
// programme. The title stays the picture's name for a screen reader.

/** How long the text title and the logo cross-fade when the logo arrives for a programme already on show (Fire `LOGO_FADE_MS`). */
export const LOGO_FADE_MS = 120;

/** The block's height in design pixels: Fire's 46 dp. */
export const TITLE_BLOCK_HEIGHT = 92;

export function PanelTitle({
  title,
  logo,
  plated,
  s,
  color,
  fontSize,
}: {
  readonly title: string;
  /** The logo, or null for the text title. */
  readonly logo: LogoPicture | null;
  /** Whether the logo sits on a dark plate (the Light theme). */
  readonly plated: boolean;
  readonly s: (px: number) => number;
  readonly color: string;
  readonly fontSize: number;
}) {
  // The text gives way only to a logo that has loaded: one that fails to decode leaves the title standing.
  const [loaded, setLoaded] = useState<string | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const thereAtFirst = useRef(logo !== null).current;
  const reveal = useRef(new Animated.Value(0)).current;
  // No logo, nothing loaded: the same picture coming back is a new `Image` that must load again.
  if (logo === null && loaded !== null) setLoaded(null);
  const has = logo !== null && loaded === logo.uri;
  useEffect(() => {
    const fade = Animated.timing(reveal, {
      toValue: has ? 1 : 0,
      duration: thereAtFirst ? 0 : LOGO_FADE_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [has, reveal, thereAtFirst]);
  // The size comes from the picture's own header, never from the image view: Vega decodes to the view's size and reports that.
  const box =
    logo !== null && width !== null
      ? logoBox(logo, width, s(TITLE_BLOCK_HEIGHT), plated ? s(12) : 0)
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
          style={{
            fontSize,
            // Fire's title: SemiBold, tracked -0.015 em.
            letterSpacing: fontSize * -0.015,
            fontFamily: setFontFor("Jost", "600"),
            color,
          }}
        >
          {title}
        </Text>
      </Animated.View>
      {logo !== null && box !== null && (
        <Animated.View
          testID="panel-logo"
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            opacity: reveal,
            ...(plated
              ? {
                  backgroundColor: LOGO_PLATE,
                  borderRadius: s(4),
                  padding: s(12),
                }
              : {}),
          }}
        >
          <Image
            source={{ uri: logo.uri }}
            accessible={false}
            resizeMode="contain"
            onLoad={(e) => {
              const said = e.nativeEvent?.source;
              traceFields("guide:logo", {
                w: logo.width,
                h: logo.height,
                rw: Math.round(said?.width ?? -1),
                rh: Math.round(said?.height ?? -1),
                bw: Math.round(box.width),
                bh: Math.round(box.height),
              });
              trace("guide:logo", "load");
              setLoaded(logo.uri);
            }}
            onError={() => {
              trace("guide:logo", "error");
              setLoaded(null);
            }}
            style={{ width: box.width, height: box.height }}
          />
        </Animated.View>
      )}
    </View>
  );
}
