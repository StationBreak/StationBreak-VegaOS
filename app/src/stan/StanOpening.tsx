// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  StyleSheet,
  Text as NativeText,
  View,
  useWindowDimensions,
  type NativeSyntheticEvent,
  type TextLayoutEventData,
} from "react-native";
import { monotonicMs } from "../input/quietGate";
import { StanGround } from "./Ground";
import { Stan } from "./Stan";
import { STAN_VIEW_BOX } from "./stanArt";
import { sampled } from "./stanMotion";
import {
  fadeAt,
  legsAt,
  OPENING_LOOP_S,
  openingDissolveMs,
  openingRemainingSeconds,
  titleAt,
} from "./stanOpening";
import {
  STAN_COLORS,
  STAN_DETAIL_GREY,
  STAN_FONTS,
  STAN_SHADOW,
  teletype,
} from "./stanStyle";
import { useLoop, useReducedMotion } from "./useLoop";

// The opening screen (the Fire app's `StanOpening`): Stan dozing, waking, standing and waving as the name comes in, on the centred ground, with the title and
// the tagline as real text over it. Draw it over the screen that follows; that screen can already be working underneath, because the opening is opaque
// until it dissolves away. It takes no key and no focus: `OpeningHost` owns the keys and says `skip`. It calls `onHandOver` once, when `appReady` and
// the name is fully in (never later, so a ready app is never held; a late one is handed over the moment it is ready, wherever the loop is), and
// `onDissolved` after the dissolve, when the host removes it. Reduced motion: the still frame (t = 3 s) for a second, then on, with no dissolve.
// One polite live region says the name once; the drawn pieces are hidden from the screen reader.

const STAGE_WIDTH = 1920;
const STAN_X = 960;
const STAN_SCALE = 1.5;
/** Where his art's origin stands when his legs are grown (Fire: `650 - (102 + h) * 1.5` with h = 64). */
const STAN_Y = 650 - (102 + 64) * STAN_SCALE;
const SHADOW = { x: 960, y: 652, ry: 20, rx: 200 + 64 };
const TITLE_SIZE = 150;
const TITLE_BASELINE = 880;
const TAGLINE_SIZE = 28;
const TAGLINE_TRACKING_EM = 10 / TAGLINE_SIZE;
const TAGLINE_BASELINE = 952;
const TAGLINE = "Put your feet up";
export const OPENING_ANNOUNCEMENT = "StationBreak";
/** Each face's ascent in ems, from its file (`hhea`): where its baseline is in a line of no set height, until the engine has measured one. */
export const FACE_ASCENT = { title: 1.045, tagline: 1.12 } as const;

/** How far below its top a line's baseline is, and the `onTextLayout` that measures it (Fire places both lines by `FirstBaseline`). */
function useBaseline(estimate: number) {
  const [measured, setMeasured] = useState<number | null>(null);
  const onTextLayout = (e: NativeSyntheticEvent<TextLayoutEventData>) => {
    const first = e.nativeEvent.lines[0];
    if (first === undefined) return;
    const baseline = first.y + first.ascender;
    // Vega's units here are unverified: a figure far from the face's own (physical px, say) keeps the estimate.
    if (baseline >= estimate * 0.75 && baseline <= estimate * 1.33) {
      setMeasured(baseline);
    }
  };
  return [measured ?? estimate, onTextLayout] as const;
}

export function StanOpening({
  appReady,
  skip,
  onHandOver,
  onDissolved,
}: {
  /** Launch has somewhere to go. */
  readonly appReady: boolean;
  /** A key: hands over at once when `appReady`; before that there is nowhere to go, so it waits for it. */
  readonly skip: boolean;
  readonly onHandOver: () => void;
  readonly onDissolved: () => void;
}) {
  const still = useReducedMotion();
  const dissolve = useRef(new Animated.Value(1)).current;
  const startedAt = useRef(monotonicMs()).current;
  const [leaving, setLeaving] = useState(false);
  const handedOver = useRef(false);
  const calls = useRef({ onHandOver, onDissolved });
  calls.current = { onHandOver, onDissolved };

  useEffect(() => {
    if (leaving) return undefined;
    const left = openingRemainingSeconds(
      (monotonicMs() - startedAt) / 1000,
      appReady,
      still,
      skip,
    );
    if (left === null) return undefined;
    const id = setTimeout(() => setLeaving(true), left * 1000);
    return () => clearTimeout(id);
  }, [appReady, skip, still, leaving, startedAt]);

  useEffect(() => {
    if (!leaving) return undefined;
    if (!handedOver.current) {
      handedOver.current = true;
      calls.current.onHandOver();
    }
    const ms = openingDissolveMs(still);
    if (ms === 0) {
      calls.current.onDissolved();
      return undefined;
    }
    const run = Animated.timing(dissolve, {
      toValue: 0,
      duration: ms,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    run.start(({ finished }) => finished && calls.current.onDissolved());
    return () => run.stop();
  }, [leaving, still, dissolve]);

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity: dissolve }]}
      pointerEvents="none"
      accessible
      aria-label={OPENING_ANNOUNCEMENT}
      aria-live="polite"
    >
      <Stage still={still} />
    </Animated.View>
  );
}

/** The picture and the name, on one loop of 6.4 s (Fire's frame clock), faded by the loop's own fade. */
function Stage({ still }: { readonly still: boolean }) {
  const { width } = useWindowDimensions();
  const k = width / STAGE_WIDTH;
  const u = STAN_SCALE * k;
  const loop = useLoop(OPENING_LOOP_S * 1000, still);
  const along = (
    f: (p: number) => number,
    corners: readonly number[],
    scale = 1,
  ) => {
    const keys = sampled((p) => f(p) * scale, OPENING_LOOP_S, corners);
    return loop.interpolate(keys);
  };
  // The title's pieces fade with the picture; each ramp's corners and the fade's are where the straight lines bend.
  const fadeCorners = [5.6, 6.2];
  const ofTitle = (
    piece: "station" | "break" | "tagline",
    from: number,
    to: number,
  ) => along((p) => titleAt(p)[piece] * fadeAt(p), [from, to, ...fadeCorners]);
  const { x, y, width: vw, height: vh } = STAN_VIEW_BOX;
  const [titleAscent, measureTitle] = useBaseline(
    TITLE_SIZE * FACE_ASCENT.title * k,
  );
  const [taglineAscent, measureTagline] = useBaseline(
    TAGLINE_SIZE * FACE_ASCENT.tagline * k,
  );
  const text = (baseline: number, ascent: number) => ({
    position: "absolute" as const,
    left: 0,
    width: STAGE_WIDTH * k,
    top: baseline * k - ascent,
  });
  return (
    <>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { opacity: along(fadeAt, fadeCorners) },
        ]}
        aria-hidden
      >
        <StanGround kind="centre" k={k} />
        <Animated.View
          style={{
            position: "absolute",
            left: (SHADOW.x - SHADOW.rx) * k,
            top: (SHADOW.y - SHADOW.ry) * k,
            width: SHADOW.rx * 2 * k,
            height: SHADOW.ry * 2 * k,
            borderRadius: SHADOW.rx * k,
            backgroundColor: STAN_SHADOW.color,
            opacity: STAN_SHADOW.alpha,
            // His legs set how wide it is.
            transform: [
              { scaleX: along((p) => (200 + legsAt(p)) / SHADOW.rx, [1, 1.5]) },
            ],
          }}
        />
        <View
          style={{
            position: "absolute",
            left: STAN_X * k + x * u,
            top: STAN_Y * k + y * u,
            width: vw * u,
            height: vh * u,
          }}
        >
          <Stan
            pose="opening"
            width={vw * u}
            still={still}
            ground="dark"
            // His loop is the stage's, as Fire draws both from one frame clock.
            shared={{ periodMs: OPENING_LOOP_S * 1000, value: loop }}
          />
        </View>
      </Animated.View>
      <Animated.View
        style={[
          text(TITLE_BASELINE, titleAscent),
          {
            flexDirection: "row",
            justifyContent: "center",
            transform: [
              { translateY: along((p) => titleAt(p).offsetY, [1.4, 1.8], k) },
            ],
          },
        ]}
        aria-hidden
      >
        <Animated.Text
          numberOfLines={1}
          allowFontScaling={false}
          onTextLayout={measureTitle}
          style={[
            styles.title,
            {
              fontSize: TITLE_SIZE * k,
              color: STAN_COLORS.dark.cream,
              opacity: ofTitle("station", 1.4, 1.8),
            },
          ]}
        >
          {"Station "}
        </Animated.Text>
        <Animated.Text
          numberOfLines={1}
          allowFontScaling={false}
          style={[
            styles.title,
            {
              fontSize: TITLE_SIZE * k,
              color: STAN_COLORS.dark.accent,
              opacity: ofTitle("break", 1.6, 2),
            },
          ]}
        >
          Break
        </Animated.Text>
      </Animated.View>
      <Animated.View
        style={[
          text(TAGLINE_BASELINE, taglineAscent),
          { opacity: ofTitle("tagline", 2.2, 2.6) },
        ]}
        aria-hidden
      >
        <NativeText
          numberOfLines={1}
          allowFontScaling={false}
          onTextLayout={measureTagline}
          style={[
            { textAlign: "center" },
            teletype(TAGLINE_SIZE * k, TAGLINE_TRACKING_EM, STAN_DETAIL_GREY),
            // The face's own line box: the baseline is then the measured ascent below its top.
            { lineHeight: undefined },
          ]}
        >
          {TAGLINE.toUpperCase()}
        </NativeText>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: STAN_FONTS.voice },
});
