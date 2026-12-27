import React, { useEffect, useState } from "react";
import {
  StyleSheet,
  Text as NativeText,
  View,
  useWindowDimensions,
} from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { formatClock } from "../guide/guideDetails";
import type { PictureRect } from "../layout/pictureRect";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { StanGround } from "../stan/Ground";
import { StanScene } from "../stan/StanScene";
import { BLOCKS, blocksLit, STILL_SECONDS } from "../stan/stanMotion";
import {
  STAN_COLORS,
  STAN_DETAIL_GREY,
  STAN_FONTS,
  STAN_GROUND,
  STAN_SHADOW,
  FONT_ASCENT as ASCENT,
  teletype,
} from "../stan/stanStyle";
import { useReducedMotion } from "../stan/useLoop";
import type { StationSpec } from "./stationCards";

// A station card as the Fire draws it (`StanScreen.kt`, v1.0.0): Fire's ground (a lift and the halftone) with Stan, and at x = 1000 of its 1920 x 1080
// stage the headline in Ranchers (cream), the wave rule (orange), the status in Space Mono Bold (orange) and the detail in Space Mono Bold (grey).
// Sizes and baselines are the Fire's stage units, scaled to the window. Stan moves as the Fire's scene does (`StanScene`). Not drawn: the cable
// banner's clearing of the bottom corners (it sits over them). In the guide's corner (`frame`) only the headline and the status are set, as
// Fire's `full` false: the rest would be tiny.

const STAGE_WIDTH = 1920;
const COLUMN_X = 1000;
const ONE_LINE_Y = 545;
const TWO_LINE_Y = 470;
const LINE_STEP = 150;
const HEADLINE_SIZE = 156;
const RULE_DROP = 52;
const STATUS_DROP = 124;
const STATUS_SIZE = 32;
const STATUS_SPACING_EM = 0.125;
const DETAIL_DROP = 168;
const DETAIL_SIZE = 28;
const DETAIL_SPACING_EM = 0.07;
/** Ranchers' capitals are about this wide in ems: the headline shrinks by this estimate until its lines are measured. */
const HEADLINE_EM_WIDTH = 0.55;
const BLOCKS_DROP = 196;
const BLOCK_STEP = 50;
const BLOCK_SIZE = 30;
const BLOCK_STROKE = 3;
const SIGN_OFF_SIZE = 46;
const SIGN_OFF_TEXT = "StationBreak";
/** The sign-off and the clock stand this far above the safe area's bottom edge. */
const SIGN_OFF_RISE = 26;
const CLOCK_SIZE = 28;
const CLOCK_TICK_MS = 10_000;
/** How far the card's lines follow the viewer's font scale (Fire `StanScreen` `MAX_FONT_SCALE`). */
const MAX_FONT_SCALE = 1.2;
/** Fire's text floor (`TEXT_FLOOR`, 10 sp) on the 1920-wide stage: the guide's corner never sets smaller. */
const TEXT_FLOOR = 20;
const NO_INSETS = { left: 0, right: 0, bottom: 0 };
const SHADOW = { x: 560, y: 862, rx: 330, ry: 34 };
const WAVES = 6;
const WAVE_PATH = `M0 20${Array.from({ length: WAVES }, (_, i) => ` q 18 ${i % 2 === 0 ? -20 : 20} 36 0`).join("")}`;

/** How much to shrink the headline so its widest line (`emWidth` ems) fits `columnWidth` stage units: 1 when it fits. */
export const headlineFit = (emWidth: number, columnWidth: number): number =>
  Math.min(1, columnWidth / (emWidth * HEADLINE_SIZE));

export function StationCard({
  spec,
  bannerShown,
  nowMs = Date.now,
  frame,
}: {
  readonly spec: StationSpec;
  readonly bannerShown: boolean;
  /** The guide's picture rectangle, when the card is drawn there rather than on the whole screen. */
  readonly frame?: PictureRect;
  /** The clock's time. */
  readonly nowMs?: () => number;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeInsets();
  const full = frame === undefined;
  // The corner is inside the safe area already.
  const { left, right, bottom } = full ? insets : NO_INSETS;
  const k = (frame?.width ?? width) / STAGE_WIDTH;
  const spoken = bannerShown ? spec.spokenUnderBanner : spec.spoken;
  const columnWidth = STAGE_WIDTH - COLUMN_X - right / k;
  const lines = spec.headline;
  const top = lines.length === 2 ? TWO_LINE_Y : ONE_LINE_Y;
  const last = top + (lines.length - 1) * LINE_STEP;
  // Each line's width in ems, as the text engine measured it (Fire measures); the estimate stands in until it has.
  const [measured, setMeasured] = useState<Readonly<Record<string, number>>>(
    {},
  );
  const emWidth = Math.max(
    ...lines.map((l) => measured[l] ?? l.length * HEADLINE_EM_WIDTH),
  );
  const fit = headlineFit(emWidth, columnWidth);
  const headlineSize = HEADLINE_SIZE * fit;
  // In stage units, so that it lands on the floor after the corner's scale.
  const statusSize = Math.max(
    STATUS_SIZE,
    (TEXT_FLOOR * width) / STAGE_WIDTH / k,
  );
  // A line is placed by its baseline: its top is the baseline less the font's ascent.
  const at = (baseline: number, size: number) => ({
    position: "absolute" as const,
    left: COLUMN_X * k,
    top: (baseline - size * ASCENT) * k,
    width: columnWidth * k,
  });
  const signOffBaseline = height / k - bottom / k - SIGN_OFF_RISE;
  return (
    <View
      testID="station-card"
      style={full ? styles.ground : [styles.corner, frame]}
      pointerEvents="none"
      role={spoken === null ? undefined : "alert"}
      aria-label={spoken ?? undefined}
      aria-hidden={spoken === null ? true : undefined}
    >
      <StanGround kind="left" k={k} />
      <View
        style={{
          position: "absolute",
          left: (SHADOW.x - SHADOW.rx) * k,
          top: (SHADOW.y - SHADOW.ry) * k,
          width: SHADOW.rx * 2 * k,
          height: SHADOW.ry * 2 * k,
          borderRadius: SHADOW.rx * k,
          backgroundColor: STAN_SHADOW.color,
          opacity: STAN_SHADOW.alpha,
        }}
        aria-hidden
      />
      <StanScene key={spec.scene} scene={spec.scene} k={k} />
      {lines.map((line, i) => (
        <NativeText
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          key={line}
          aria-hidden
          numberOfLines={1}
          // Wide enough never to cut the line, so its measured width is its own.
          onTextLayout={(e) => {
            const w = e.nativeEvent.lines[0]?.width ?? 0;
            const em = w / (headlineSize * k);
            if (em > 0 && Math.abs(em - (measured[line] ?? 0)) > 0.001) {
              setMeasured((m) => ({ ...m, [line]: em }));
            }
          }}
          style={[
            {
              ...at(top + i * LINE_STEP, headlineSize),
              width: STAGE_WIDTH * k,
            },
            {
              color: STAN_COLORS.dark.cream,
              fontFamily: STAN_FONTS.voice,
              fontSize: headlineSize * k,
              lineHeight: headlineSize * k,
            },
          ]}
        >
          {line}
        </NativeText>
      ))}
      <Svg
        style={{
          position: "absolute",
          left: (COLUMN_X + 4) * k,
          top: (last + RULE_DROP - 20) * k,
        }}
        width={240 * k}
        height={40 * k}
        viewBox="0 0 240 40"
      >
        <Path
          d={WAVE_PATH}
          fill="none"
          stroke={STAN_COLORS.dark.accent}
          strokeWidth={9}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
      <NativeText
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        aria-hidden
        numberOfLines={1}
        style={[
          at(last + STATUS_DROP, statusSize),
          teletype(statusSize * k, STATUS_SPACING_EM, STAN_COLORS.dark.accent),
        ]}
      >
        {spec.status}
      </NativeText>
      {full && (
        <>
          {spec.detail !== null && (
            <NativeText
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              aria-hidden
              numberOfLines={1}
              style={[
                at(last + DETAIL_DROP, DETAIL_SIZE),
                teletype(DETAIL_SIZE * k, DETAIL_SPACING_EM, STAN_DETAIL_GREY),
              ]}
            >
              {spec.detail.toUpperCase()}
            </NativeText>
          )}
          {spec.scene === "standby" && (
            <StandbyBlocks k={k} top={last + BLOCKS_DROP} />
          )}
          <NativeText
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            aria-hidden
            numberOfLines={1}
            style={{
              position: "absolute",
              left,
              top: (signOffBaseline - SIGN_OFF_SIZE * ASCENT) * k,
              color: STAN_COLORS.dark.cream,
              fontFamily: STAN_FONTS.voice,
              fontSize: SIGN_OFF_SIZE * k,
              lineHeight: SIGN_OFF_SIZE * k,
            }}
          >
            {SIGN_OFF_TEXT}
          </NativeText>
          <Clock
            nowMs={nowMs}
            style={{
              position: "absolute",
              right,
              width: 400 * k,
              textAlign: "right",
              top: (signOffBaseline - CLOCK_SIZE * ASCENT) * k,
              ...teletype(CLOCK_SIZE * k, 0, STAN_DETAIL_GREY),
            }}
          />
        </>
      )}
    </View>
  );
}

/** The time of day at the safe area's bottom right, kept up to date while the card is up. */
function Clock({
  nowMs,
  style,
}: {
  readonly nowMs: () => number;
  readonly style: object;
}) {
  const [text, setText] = useState(() => formatClock(nowMs()));
  useEffect(() => {
    const tick = setInterval(
      () => setText(formatClock(nowMs())),
      CLOCK_TICK_MS,
    );
    return () => clearInterval(tick);
  }, [nowMs]);
  return (
    <NativeText
      aria-hidden
      numberOfLines={1}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={style}
    >
      {text}
    </NativeText>
  );
}

/** The stand-by counter: seven squares outlined in grey, one more lit in orange every beat, then dark again (Fire `StanArt`, `blocks`). */
function StandbyBlocks({
  k,
  top,
}: {
  readonly k: number;
  readonly top: number;
}) {
  const reduced = useReducedMotion();
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (reduced) return undefined;
    setBeat(0);
    const tick = setInterval(() => setBeat((b) => b + 1), BLOCKS.beatMs);
    return () => clearInterval(tick);
  }, [reduced]);
  // Reduced motion holds Fire's still frame (t = 3 s).
  const lit = blocksLit(
    reduced ? Math.floor((STILL_SECONDS * 1000) / BLOCKS.beatMs) : beat,
  );
  return (
    <>
      {Array.from({ length: BLOCKS.count }, (_, i) => (
        <View
          key={i}
          aria-hidden
          style={{
            position: "absolute",
            left: (COLUMN_X + 4 + BLOCK_STEP * i) * k,
            top: top * k,
            width: BLOCK_SIZE * k,
            height: BLOCK_SIZE * k,
            borderWidth: BLOCK_STROKE * k,
            borderColor: STAN_DETAIL_GREY,
            backgroundColor: i < lit ? STAN_COLORS.dark.accent : undefined,
          }}
        />
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  corner: {
    position: "absolute",
    overflow: "hidden",
    backgroundColor: STAN_GROUND.edge,
  },
  ground: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: STAN_GROUND.edge,
  },
});
