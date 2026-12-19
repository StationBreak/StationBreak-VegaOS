import React from "react";
import {
  StyleSheet,
  Text as NativeText,
  View,
  useWindowDimensions,
} from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { Stan } from "../stan/Stan";
import { STAN_COLORS, STAN_DETAIL_GREY, STAN_FONTS } from "../stan/stanStyle";
import type { StationSpec } from "./stationCards";

// A station card as the Fire draws it (`StanScreen.kt`, v1.0.0): an opaque full-screen Ink ground with Stan, and at x = 1000 of its 1920 x 1080
// stage the headline in Ranchers (cream), the wave rule (orange), the status in Space Mono Bold (orange) and the detail in Space Mono Bold (grey).
// Sizes and baselines are the Fire's stage units, scaled to the window. Not drawn: the standby block counter, the "StationBreak" sign-off and the
// clock (the banner sits over those corners), Stan's animation, and the Fire's measured shrink of a wide headline (estimated here).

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
/** Ranchers' capitals are about this wide in ems: the headline shrinks to fit the column by this estimate. */
const HEADLINE_EM_WIDTH = 0.55;
const ASCENT = 0.8;
const WAVES = 6;
const WAVE_PATH = `M0 20${Array.from({ length: WAVES }, (_, i) => ` q 18 ${i % 2 === 0 ? -20 : 20} 36 0`).join("")}`;

export function StationCard({
  spec,
  bannerShown,
}: {
  readonly spec: StationSpec;
  readonly bannerShown: boolean;
}) {
  const { width } = useWindowDimensions();
  const { right } = useSafeInsets();
  const k = width / STAGE_WIDTH;
  const spoken = bannerShown ? spec.spokenUnderBanner : spec.spoken;
  const columnWidth = STAGE_WIDTH - COLUMN_X - right / k;
  const lines = spec.headline;
  const top = lines.length === 2 ? TWO_LINE_Y : ONE_LINE_Y;
  const last = top + (lines.length - 1) * LINE_STEP;
  const widest = Math.max(...lines.map((l) => l.length));
  const fit = Math.min(
    1,
    columnWidth / (widest * HEADLINE_EM_WIDTH * HEADLINE_SIZE),
  );
  const headlineSize = HEADLINE_SIZE * fit;
  // A line is placed by its baseline: its top is the baseline less the font's ascent.
  const at = (baseline: number, size: number) => ({
    position: "absolute" as const,
    left: COLUMN_X * k,
    top: (baseline - size * ASCENT) * k,
    width: columnWidth * k,
  });
  return (
    <View
      style={styles.ground}
      pointerEvents="none"
      role={spoken === null ? undefined : "alert"}
      aria-label={spoken ?? undefined}
      aria-hidden={spoken === null ? true : undefined}
    >
      <View
        style={{
          position: "absolute",
          left: 120 * k,
          top: 270 * k,
          width: 640 * k,
        }}
        aria-hidden
      >
        <GuideThemeProvider theme="dark" setTheme={noop}>
          <Stan pose={spec.pose} width={640 * k} />
        </GuideThemeProvider>
      </View>
      {lines.map((line, i) => (
        <NativeText
          key={line}
          aria-hidden
          numberOfLines={1}
          style={[
            at(top + i * LINE_STEP, headlineSize),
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
        aria-hidden
        numberOfLines={1}
        style={[
          at(last + STATUS_DROP, STATUS_SIZE),
          teletype(STATUS_SIZE * k, STATUS_SPACING_EM, STAN_COLORS.dark.accent),
        ]}
      >
        {spec.status}
      </NativeText>
      {spec.detail !== null && (
        <NativeText
          aria-hidden
          numberOfLines={1}
          style={[
            at(last + DETAIL_DROP, DETAIL_SIZE),
            teletype(DETAIL_SIZE * k, DETAIL_SPACING_EM, STAN_DETAIL_GREY),
          ]}
        >
          {spec.detail}
        </NativeText>
      )}
    </View>
  );
}

const noop = () => undefined;

const teletype = (size: number, spacingEm: number, color: string) => ({
  color,
  fontFamily: STAN_FONTS.teletype,
  fontSize: size,
  lineHeight: size,
  letterSpacing: size * spacingEm,
});

const styles = StyleSheet.create({
  ground: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: STAN_COLORS.dark.ink,
  },
});
