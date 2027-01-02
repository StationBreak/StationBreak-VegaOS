// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The full-screen slate of "The set" (Fire core/ui SlateScaffold.kt and SlateLayout.kt at cf592f27, SPEC 3.9): the chassis, the large
// tube at (80, 46) design px with the Jade glow backdrop (B1, Fire's default) filling its opening, and the sign-off row under it,
// the wordmark left and the clock right.
import React, { useEffect, useState } from "react";
import { Image, StyleSheet, useWindowDimensions, View } from "react-native";
import { formatClock } from "../guide/guideDetails";
import { DESIGN_WIDTH, dpFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { SET_COLORS } from "../layout/setTheme";
import { SET_TABULAR, setFontFor } from "../layout/setType";
import { Text } from "../layout/Text";
import { SetWordmark } from "./SetWordmark";
import { TubeFrame } from "./TubeFrame";
import { TUBES, tubeBounds } from "./tubeGeometry";

/** Fire's `SlateLayout`, in design px. */
export const SLATE = {
  tubeX: 80,
  tubeY: 46,
  signOffTop: 970,
  signOffHeight: 62,
  wordmarkHeight: 60,
} as const;

const BACKDROPS = {
  dark: require("../../assets/set/backdrop/backdrop_b1_jade_glow_night.png"),
  light: require("../../assets/set/backdrop/backdrop_b1_jade_glow_day.png"),
} as const;

/** The time, redrawn on each minute. */
function useMinuteClock(): string {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), 60_000 - (now % 60_000));
    return () => clearTimeout(timer);
  }, [now]);
  return formatClock(now);
}

/** In line with the tube's sides, but never outside the viewer's safe area. */
function SignOffRow() {
  const { theme } = useGuideTheme();
  const { width } = useWindowDimensions();
  const safe = useSafeInsets();
  const k = width / DESIGN_WIDTH;
  const inset = Math.max(SLATE.tubeX * k, safe.left);
  const clock = useMinuteClock();
  return (
    <View
      style={[
        styles.signOff,
        {
          left: inset,
          right: inset,
          top: SLATE.signOffTop * k,
          height: SLATE.signOffHeight * k,
        },
      ]}
    >
      <SetWordmark layout="horizontal" height={SLATE.wordmarkHeight} />
      <Text
        style={[
          SET_TABULAR,
          {
            fontFamily: setFontFor("PlusJakartaSans", "700"),
            fontSize: dpFor(width)(14),
            color: SET_COLORS[theme].textPrimary,
          },
        ]}
      >
        {clock}
      </Text>
    </View>
  );
}

/**
 * Lays its children over the whole screen, in screen coordinates, from inside the slate's tube, which crops them to its opening
 * (Fire `slateScreen`).
 */
export function SlateScreen({
  children,
}: {
  readonly children: React.ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const k = width / DESIGN_WIDTH;
  const bounds = tubeBounds(TUBES.slate);
  return (
    <View
      style={{
        position: "absolute",
        left: -(SLATE.tubeX + bounds.left) * k,
        top: -(SLATE.tubeY + bounds.top) * k,
        width,
        height,
      }}
    >
      {children}
    </View>
  );
}

/** `children` lie over the backdrop inside the tube. The splash and the launch check pass `signOff={false}`. */
export function SlateScaffold({
  signOff = true,
  children,
}: {
  readonly signOff?: boolean;
  readonly children?: React.ReactNode;
}) {
  const { theme } = useGuideTheme();
  const { width } = useWindowDimensions();
  const k = width / DESIGN_WIDTH;
  return (
    <View
      style={[styles.screen, { backgroundColor: SET_COLORS[theme].chassis }]}
    >
      <View
        style={[styles.tube, { left: SLATE.tubeX * k, top: SLATE.tubeY * k }]}
      >
        <TubeFrame kind="slate">
          <Image
            source={BACKDROPS[theme]}
            resizeMode="cover"
            aria-hidden={true}
            style={styles.backdrop}
          />
          {children}
        </TubeFrame>
      </View>
      {signOff && <SignOffRow />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  tube: { position: "absolute" },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    width: "100%",
    height: "100%",
  },
  signOff: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
});
