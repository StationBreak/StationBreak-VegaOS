// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The setup screens that stand on The Set's slate (Fire feature/onboarding SetupScaffold.kt, its three stages, and SetupColumn.kt
// at cf592f27): the tube and its backdrop under Fire's dark wash, and Stan. Night in either appearance, as Fire's. A `corner` screen
// (welcome, server, sign-in, the libraries, and what cannot go on) has its column on the left and Stan bottom right; the launch check is centred under the
// stacked wordmark, with no sign-off row; the first sync has Stan on the left and the wordmark and lines on the right.
import React from "react";
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type TextStyle,
} from "react-native";
import {
  Defs,
  RadialGradient,
  Rect,
  Stop,
  Svg,
} from "@amazon-devices/react-native-svg";
import { DESIGN_WIDTH, dpFor } from "../layout/designScale";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import { useSafeInsets, useScreenFit } from "../layout/ScreenFitContext";
import { safeInsets } from "../layout/screenFit";
import { SET_COLORS, SET_WASH } from "../layout/setTheme";
import { setFontFor } from "../layout/setType";
import { useSetupType } from "../layout/useSetupType";
import { SetWordmark } from "../set/SetWordmark";
import { SlateScaffold } from "../set/SlateScaffold";
import { TUBES, tubeBounds } from "../set/tubeGeometry";
import { STAN_WIDTH, StanStand } from "../stan/StanHost";
import type { StanCue } from "../stan/stanCues";
import { useDoze } from "../stan/useDoze";
import { SetLookContext } from "./SetupFrame";

/** A corner screen's column at most, and Stan's host and a gap beside it (Fire `HOST_COLUMN`: 320 + 24). */
const COLUMN_WIDTH = 640;
const STAN_COLUMN = STAN_WIDTH + 24;
/** Below this height Stan is left out: a short window must never be crowded by him (Fire `MIN_HOST_HEIGHT`). */
const MIN_HOST_HEIGHT = 400;
/** Fire's `ContentWidth` and `StackedWordmarkHeight` (dp), and its `Gap`. */
const CONTENT_WIDTH = 480;
const WORDMARK_HEIGHT = 80;
const GAP = 24;
/** Fire's `TOP_OFFSET`, its `server.Gap` and `LowerLip` (dp), on a corner screen. */
const TOP_OFFSET = 0.1;
const COLUMN_GAP = 20;
const LOWER_LIP = 24;

// The slate is night only (Fire): with a setter that does nothing, nothing under it can leave the pinned dark theme.
const keepTheme = () => {};

/** The headline (Jost), body and muted lines of a slate stage, at the setup sizes. */
export function useSlateText(): Record<
  "headline" | "body" | "muted",
  TextStyle
> {
  const type = useSetupType();
  const set = SET_COLORS.dark;
  const body = {
    ...type.body,
    fontFamily: setFontFor("PlusJakartaSans", "400"),
    color: set.textPrimary,
  };
  return {
    headline: {
      ...type.headline,
      fontFamily: setFontFor("Jost", "700"),
      color: set.textPrimary,
    },
    body,
    muted: { ...body, color: set.textSecondary },
  };
}

/** Fire's `WASH`: a circle from the middle to the shorter side's half, 30% to 55% of a near-black green. */
function Wash() {
  const k = useWindowDimensions().width / DESIGN_WIDTH;
  const bounds = tubeBounds(TUBES.slate);
  const width = bounds.width * k;
  const height = bounds.height * k;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" aria-hidden>
      <Svg width={width} height={height}>
        <Defs>
          <RadialGradient
            id="setupWash"
            gradientUnits="userSpaceOnUse"
            cx={width / 2}
            cy={height / 2}
            r={Math.min(width, height) / 2}
          >
            <Stop offset={0} stopColor={SET_WASH} stopOpacity={0.3} />
            <Stop offset={0.5} stopColor={SET_WASH} stopOpacity={0.42} />
            <Stop offset={1} stopColor={SET_WASH} stopOpacity={0.55} />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={height} fill="url(#setupWash)" />
      </Svg>
    </View>
  );
}

/**
 * Fire's `Corner` stage with its `SetupColumn`: the column inside the safe area of the tube's opening, Stan's column kept clear on
 * the right whether he is there or not. With `pinned` (the step's headline) that stays put and only the controls scroll under it;
 * a `footer` is pinned under them, so what the step ends in stays on screen however long the list is.
 */
function Corner({
  stan,
  pinned,
  footer,
  children,
}: {
  readonly stan: StanCue | null;
  readonly pinned?: React.ReactNode;
  readonly footer?: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const dp = dpFor(width);
  const k = width / DESIGN_WIDTH;
  const bounds = tubeBounds(TUBES.slate);
  const safe = safeInsets(
    bounds.width * k,
    bounds.height * k,
    useScreenFit().fit,
  );
  const pinnedAbove = pinned !== undefined;
  const gap = { gap: dp(COLUMN_GAP) };
  return (
    <View style={styles.fill} testID="setup-slate">
      <View
        style={[
          styles.room,
          {
            paddingLeft: safe.left,
            paddingRight: safe.right + dp(STAN_COLUMN),
            paddingTop: pinnedAbove ? safe.top : bounds.height * k * TOP_OFFSET,
            paddingBottom: Math.max(safe.bottom, dp(LOWER_LIP)),
          },
        ]}
      >
        <View style={[styles.column, { maxWidth: dp(COLUMN_WIDTH) }, gap]}>
          {pinned}
          <ScrollView
            style={styles.room}
            contentContainerStyle={gap}
            testID="setup-content"
          >
            {children}
          </ScrollView>
          {footer}
        </View>
      </View>
      {stan !== null && height >= dp(MIN_HOST_HEIGHT) && (
        <View
          style={[styles.host, { right: safe.right, bottom: safe.bottom }]}
          pointerEvents="none"
        >
          <StanStand cue={stan} />
        </View>
      )}
    </View>
  );
}

/** Fire's `Centre` and `Split` stages, with the stacked wordmark over the screen's own lines. */
function Stage({
  split,
  stan,
  children,
}: {
  readonly split: boolean;
  readonly stan: StanCue | null;
  readonly children: React.ReactNode;
}) {
  const dp = dpFor(useWindowDimensions().width);
  const insets = useSafeInsets();
  const gap = { gap: dp(GAP) };
  return (
    <View
      style={[
        styles.fill,
        split ? styles.split : styles.centre,
        split ? { paddingLeft: insets.left, paddingRight: insets.right } : gap,
      ]}
      testID="setup-slate"
    >
      <View style={split && styles.half}>
        {stan !== null && <StanStand cue={stan} />}
      </View>
      <View style={split && styles.half}>
        <View
          style={[
            gap,
            split
              ? { width: "100%", maxWidth: dp(CONTENT_WIDTH) }
              : styles.centre,
          ]}
        >
          <SetWordmark layout="stacked" height={WORDMARK_HEIGHT * 2} />
          {children}
        </View>
      </View>
    </View>
  );
}

export const SetupSlate = ({
  stage,
  cue,
  pinned,
  footer,
  children,
}: {
  readonly stage: "corner" | "centre" | "split";
  /** Stan's step; null leaves him out. */
  readonly cue: StanCue | null;
  /** A corner screen's headline, held above what scrolls. */
  readonly pinned?: React.ReactNode;
  /** A corner screen's last controls, held below what scrolls. */
  readonly footer?: React.ReactNode;
  readonly children: React.ReactNode;
}) => {
  const stan = useDoze(cue);
  return (
    <GuideThemeProvider theme="dark" setTheme={keepTheme}>
      <SetLookContext.Provider value="dark">
        <SlateScaffold signOff={stage !== "centre"}>
          <Wash />
          {stage === "corner" ? (
            <Corner stan={stan} pinned={pinned} footer={footer}>
              {children}
            </Corner>
          ) : (
            <Stage split={stage === "split"} stan={stan}>
              {children}
            </Stage>
          )}
        </SlateScaffold>
      </SetLookContext.Provider>
    </GuideThemeProvider>
  );
};

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFillObject, justifyContent: "center" },
  centre: { alignItems: "center" },
  split: { flexDirection: "row" },
  half: { flex: 1, justifyContent: "center", alignItems: "center" },
  room: { flex: 1 },
  column: { flex: 1, width: "100%", alignSelf: "center" },
  host: { position: "absolute" },
});
