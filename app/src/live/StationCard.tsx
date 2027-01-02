import React, { useEffect, useState } from "react";
import {
  StyleSheet,
  Text as NativeText,
  View,
  useWindowDimensions,
} from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import type { PictureRect } from "../layout/pictureRect";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { SET_COLORS } from "../layout/setTheme";
import { setFontFor, type SetFontFamily } from "../layout/setType";
import { SLATE, SlateScaffold, SlateScreen } from "../set/SlateScaffold";
import { TUBES } from "../set/tubeGeometry";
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
} from "../stan/stanStyle";
import { useReducedMotion } from "../stan/useLoop";
import type { StationSpec } from "./stationCards";

// A station card as Fire's redesign "The set" draws it (`StanScreen.kt` and `SlateFlow.kt` at cf592f27): Stan on the left and, at x = 1000
// of its 1920 x 1080 stage, the headline in Ranchers (cream), the wave rule (orange), the status in Jost Bold (light amber) and the detail in
// Plus Jakarta Sans SemiBold (cream). Full screen it is on the slate (`SlateScaffold`: the tube, its backdrop and the sign-off row), night in
// either appearance as Fire's, with the copy one column centred in the tube. In the guide's corner (`frame`) it keeps Fire's ground and only
// the headline and the status are set, as Fire's `full` false: the rest would be tiny. Sizes are Fire's stage units, scaled to the window.
// Stan moves as the Fire's scene does (`StanScene`). Not drawn: the cable banner's clearing of the card (it sits over it), and the channel
// name Fire now puts after "TUNING CHANNEL n".

const STAGE_WIDTH = 1920;
const COLUMN_X = 1000;
const ONE_LINE_Y = 530;
const TWO_LINE_Y = 408;
const LINE_STEP = 125;
const HEADLINE_SIZE = 128;
const RULE_DROP = 48;
const STATUS_DROP = 125;
const STATUS_SIZE = 44;
const STATUS_SPACING_EM = 0.04;
const DETAIL_X = 1004;
const DETAIL_SIZE = 34;
/** The column stops this far (stage units) inside the slate tube's right edge (Fire `SlateLayout.TextRight`). */
const TEXT_INSET = 48;
const OPENING_TOP = SLATE.tubeY + TUBES.slate.openingY;
const OPENING_CENTRE = OPENING_TOP + TUBES.slate.openingHeight / 2;
const TEXT_RIGHT =
  SLATE.tubeX + TUBES.slate.openingX + TUBES.slate.openingWidth - TEXT_INSET;
/** Ranchers' capitals are about this wide in ems: the headline shrinks by this estimate until its lines are measured. */
const HEADLINE_EM_WIDTH = 0.55;
const BLOCK_STEP = 50;
const BLOCK_SIZE = 30;
const BLOCK_STROKE = 3;
const keepTheme = () => {};
/** How far the card's lines follow the viewer's font scale (Fire `StanScreen` `MAX_FONT_SCALE`). */
const MAX_FONT_SCALE = 1.2;
/** Fire's text floor (`TEXT_FLOOR`, 10 sp) on the 1920-wide stage: the guide's corner never sets smaller. */
const TEXT_FLOOR = 20;
const SHADOW = { x: 560, y: 862, rx: 330, ry: 34 };
const WAVES = 6;
const WAVE_PATH = `M0 20${Array.from({ length: WAVES }, (_, i) => ` q 18 ${i % 2 === 0 ? -20 : 20} 36 0`).join("")}`;

/**
 * Where a full slate's copy sits (Fire `slateFlow`, SPEC Q18): headline baseline, wave rule, status and detail baselines and the counter's
 * top, one column centred on the tube's opening. Fire also drops the detail when a second status line would push the column too low; with one
 * status line it always fits.
 */
export function slateFlow(headlineLines: number, hasDetail: boolean) {
  // From the first headline baseline: 24 to the rule (which bends 10 each way), 28 and a 32 cap to the status, 12 and a 25 cap to the
  // detail, 28 to the counter (30 tall). The headline's cap is 92.
  const rule = (headlineLines - 1) * LINE_STEP + 34;
  const status = rule + 70;
  const detail = status + 37;
  const blocks = (hasDetail ? detail : status) + 28;
  const headline = OPENING_CENTRE - (blocks + 30 - 92) / 2;
  return {
    headline,
    rule: headline + rule,
    status: headline + status,
    detail: headline + detail,
    blocks: headline + blocks,
  };
}

/** How much to shrink the headline so its widest line (`emWidth` ems) fits `columnWidth` stage units: 1 when it fits. */
export const headlineFit = (emWidth: number, columnWidth: number): number =>
  Math.min(1, columnWidth / (emWidth * HEADLINE_SIZE));

export function StationCard({
  spec,
  bannerShown,
  frame,
}: {
  readonly spec: StationSpec;
  readonly bannerShown: boolean;
  /** The guide's picture rectangle, when the card is drawn there rather than on the whole screen. */
  readonly frame?: PictureRect;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeInsets();
  const full = frame === undefined;
  const k = (frame?.width ?? width) / STAGE_WIDTH;
  const spoken = bannerShown ? spec.spokenUnderBanner : spec.spoken;
  // Full screen, the column ends inside the safe area and short of the tube's edge, the nearer.
  const columnWidth =
    (full
      ? Math.min(STAGE_WIDTH - insets.right / k, TEXT_RIGHT)
      : STAGE_WIDTH) - COLUMN_X;
  const lines = spec.headline;
  const flow = full ? slateFlow(lines.length, spec.detail !== null) : null;
  const top = flow?.headline ?? (lines.length === 2 ? TWO_LINE_Y : ONE_LINE_Y);
  const last = top + (lines.length - 1) * LINE_STEP;
  const ruleY = flow?.rule ?? last + RULE_DROP;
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
  const at = (
    baseline: number,
    size: number,
    x = COLUMN_X,
    lineWidth = columnWidth - (x - COLUMN_X),
  ) => ({
    position: "absolute" as const,
    left: x * k,
    top: (baseline - size * ASCENT) * k,
    width: lineWidth * k,
  });
  const face = (size: number, family: SetFontFamily, color: string) => ({
    color,
    fontFamily: family,
    fontSize: size * k,
    lineHeight: size * k,
  });
  const stage = (
    <>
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
            at(top + i * LINE_STEP, headlineSize, COLUMN_X, STAGE_WIDTH),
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
          top: (ruleY - 20) * k,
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
          at(flow?.status ?? last + STATUS_DROP, statusSize, DETAIL_X),
          face(
            statusSize,
            setFontFor("Jost", "700"),
            SET_COLORS.dark.statusAmber,
          ),
          { letterSpacing: statusSize * STATUS_SPACING_EM * k },
        ]}
      >
        {spec.status}
      </NativeText>
      {flow !== null && spec.detail !== null && (
        <NativeText
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          aria-hidden
          numberOfLines={1}
          style={[
            at(flow.detail, DETAIL_SIZE, DETAIL_X),
            face(
              DETAIL_SIZE,
              setFontFor("PlusJakartaSans", "600"),
              STAN_COLORS.dark.cream,
            ),
          ]}
        >
          {spec.detail.toUpperCase()}
        </NativeText>
      )}
      {flow !== null && spec.scene === "standby" && (
        <StandbyBlocks k={k} top={flow.blocks} />
      )}
    </>
  );
  return (
    <View
      testID="station-card"
      style={full ? StyleSheet.absoluteFill : [styles.corner, frame]}
      pointerEvents="none"
      role={spoken === null ? undefined : "alert"}
      aria-label={spoken ?? undefined}
      aria-hidden={spoken === null ? true : undefined}
    >
      {full ? (
        // Night in either appearance, as Fire's station slates.
        <GuideThemeProvider theme="dark" setTheme={keepTheme}>
          <SlateScaffold>
            <SlateScreen>{stage}</SlateScreen>
          </SlateScaffold>
        </GuideThemeProvider>
      ) : (
        <>
          <StanGround kind="left" k={k} />
          {stage}
        </>
      )}
    </View>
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
});
