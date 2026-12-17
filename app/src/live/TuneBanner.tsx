// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useMemo } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { Text } from "../layout/Text";
import { guideFigures, guideText } from "../layout/typography";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { ChannelMark } from "../marks/ChannelMark";
import { markInitialsOf } from "../marks/markInitials";
import { ACTION_WORDS, type ActionKey } from "./actionsRow";
import {
  LABEL_WORDS,
  nextParts,
  nextSpoken,
  showsProgress,
  type BannerLabel,
  type NextProgram,
} from "./bannerLabel";

// The tune banner, as Fire's `CableBanner` (feature/live/.../ui/CableBanner.kt, v1.0.0): a strip along the bottom of the safe area in the
// guide's colours inside a 1 dp border, a 2 dp progress line along its top, then one row: the channel's mark and number, the title, and
// under it one line of the label (NOW), the episode line, the slot and the minutes left. Sizes are Fire's dp at 2x, scaled to the screen.
// The label (Tuning in, Now, Up next, Programme change) and the "Next" line on the right are drawn (`bannerLabel.ts`). Not drawn here: the
// Select banner's buttons and chips (the Info and Last actions) and "N min in".

/** What the banner shows: the channel, and the programme on it when there is one. */
export interface TuneBannerData {
  readonly channel: number;
  readonly name: string;
  readonly markKey: string | null;
  readonly title: string | null;
  readonly episode: string | null;
  /** "8:00 – 8:30 PM · 22 min left"; null for a slate or off air. */
  readonly meta: string | null;
  /** The programme's slot, for the progress line; null for a slate or off air. */
  readonly startMs: number | null;
  readonly endMs: number | null;
  /** The label before the line (`bannerLabel.ts`); null for a slate with nothing coming up, or off air. */
  readonly label: BannerLabel | null;
  /** The programme that follows, for the "Next" line on the right; null for none. */
  readonly next: NextProgram | null;
}

/** Fire's `channelNumber`: two digits at least. */
export function bannerNumber(channel: number): string {
  return String(channel).padStart(2, "0");
}

/** How far through its slot the programme is at `nowMs`, 0 to 1 (Fire `ProgressLine`); 0 with no slot. */
export function bannerProgress(
  startMs: number | null,
  endMs: number | null,
  nowMs: number,
): number {
  if (startMs === null || endMs === null || endMs <= startMs) return 0;
  return Math.min(1, Math.max(0, (nowMs - startMs) / (endMs - startMs)));
}

const DESIGN_WIDTH = 1920;

export function TuneBanner(props: {
  readonly banner: TuneBannerData;
  readonly nowMs: number;
  /** The Select banner's row of buttons under a 1 dp rule (Fire `ActionsRow`); null for the tune banner. */
  readonly buttons?:
    | readonly {
        readonly key: ActionKey;
        readonly focused: boolean;
      }[]
    | null;
}): React.JSX.Element {
  const { banner, nowMs, buttons = null } = props;
  // Fire's live chrome is always Dark (`ChromeTheme`), whatever the viewer's appearance.
  const colors = GUIDE_COLORS.dark;
  const insets = useSafeInsets();
  const { width } = useWindowDimensions();
  const s = useMemo(
    () => (px: number) => Math.round((px * width) / DESIGN_WIDTH),
    [width],
  );
  const markBox = useMemo(() => ({ width: s(80), height: s(44) }), [s]);
  const progress = bannerProgress(banner.startMs, banner.endMs, nowMs);
  const label =
    banner.label === null ? null : LABEL_WORDS[banner.label].toUpperCase();
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${bannerNumber(banner.channel)} ${banner.name}${banner.title !== null ? ` ${banner.title}` : ""}`}
      style={[
        styles.strip,
        {
          left: insets.left,
          right: insets.right,
          bottom: insets.bottom,
          minHeight: buttons === null ? s(116) : s(204),
          backgroundColor: colors.card,
          borderColor: colors.line,
          borderWidth: 1,
        },
      ]}
    >
      {/* A card for what comes next has not begun: a blank 2 dp where the line would be (Fire). */}
      <View style={{ height: s(4), backgroundColor: colors.line }}>
        {showsProgress(banner.label) && (
          <View
            style={{
              height: s(4),
              width: `${Math.round(progress * 100)}%`,
              backgroundColor: colors.focusFill,
            }}
          />
        )}
      </View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          minHeight: s(108),
          paddingHorizontal: s(32),
        }}
      >
        <ChannelMark
          markKey={banner.markKey}
          initials={markInitialsOf(banner.name)}
          box={markBox}
          fontSize={s(24)}
          color={colors.textPrimary}
          tint={colors.markTint}
        />
        <Text
          style={{
            marginLeft: s(20),
            fontSize: s(26),
            ...guideFigures("500"),
            color: colors.textSecondary,
          }}
        >
          {bannerNumber(banner.channel)}
        </Text>
        {/* With no mark to say which channel this is, the name follows the number (Fire: so it is not initials alone). */}
        {banner.markKey === null && (
          <Text
            numberOfLines={1}
            style={{
              marginLeft: s(16),
              maxWidth: s(280),
              fontSize: s(26),
              ...guideText("500"),
              color: colors.textSecondary,
            }}
          >
            {banner.name}
          </Text>
        )}
        <View style={{ flex: 1, marginLeft: s(28), justifyContent: "center" }}>
          {banner.title !== null && (
            <Text
              numberOfLines={1}
              style={{
                fontSize: s(36),
                ...guideText("bold"),
                color: colors.textPrimary,
              }}
            >
              {banner.title}
            </Text>
          )}
          {(label !== null ||
            banner.episode !== null ||
            banner.meta !== null) && (
            <View style={{ flexDirection: "row", marginTop: s(6) }}>
              {label !== null && (
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: s(20),
                    fontFamily: "SpaceMono-Bold",
                    letterSpacing: s(20) * 0.13,
                    color: colors.focusFill,
                  }}
                >
                  {label}
                </Text>
              )}
              {banner.episode !== null && <Separator />}
              {banner.episode !== null && (
                <Text
                  numberOfLines={1}
                  style={[
                    styles.meta,
                    {
                      fontSize: s(22),
                      color: colors.textSecondary,
                      flexShrink: 1,
                    },
                  ]}
                >
                  {banner.episode}
                </Text>
              )}
              {banner.meta !== null && <Separator />}
              {banner.meta !== null && (
                <Text
                  numberOfLines={1}
                  style={[
                    styles.meta,
                    { fontSize: s(22), color: colors.textSecondary },
                  ]}
                >
                  {banner.meta}
                </Text>
              )}
            </View>
          )}
        </View>
        {banner.next !== null && <NextLine next={banner.next} s={s} />}
      </View>
      {buttons !== null && (
        <>
          <View style={{ height: 1, backgroundColor: colors.line }} />
          <View
            accessibilityLabel="Channel actions"
            style={{
              flexDirection: "row",
              alignItems: "center",
              minHeight: s(86),
              paddingHorizontal: s(32),
            }}
          >
            {buttons.map(({ key, focused }) => (
              <View
                key={key}
                accessible
                accessibilityRole="button"
                accessibilityState={{ selected: focused }}
                style={{
                  minHeight: s(56),
                  minWidth: s(88),
                  marginRight: s(16),
                  paddingHorizontal: s(24),
                  borderRadius: 4,
                  justifyContent: "center",
                  backgroundColor: focused ? colors.focusFill : colors.card,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: s(24),
                    ...guideText("500"),
                    color: focused ? colors.focusText : colors.textPrimary,
                  }}
                >
                  {ACTION_WORDS[key]}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

/**
 * The "Next" line on the right of the row: "Up next: <title> at <time>", 11 sp secondary text, right-aligned, at most 280 dp wide. The
 * title alone is cut when the line is long, so the time always shows (Fire `NextLineLook`, `BannerText.nextLine`); a screen reader is
 * given the line whole.
 */
function NextLine(props: {
  readonly next: NextProgram;
  readonly s: (px: number) => number;
}): React.JSX.Element {
  const { lead, title, tail } = nextParts(props.next);
  const style = {
    fontSize: props.s(22),
    ...guideText("400"),
    color: GUIDE_COLORS.dark.textSecondary,
  };
  return (
    <View
      accessible
      accessibilityLabel={nextSpoken(props.next)}
      style={{
        flexDirection: "row",
        justifyContent: "flex-end",
        marginLeft: props.s(32),
        maxWidth: props.s(560),
      }}
    >
      <Text style={style}>{lead}</Text>
      <Text numberOfLines={1} style={[style, { flexShrink: 1 }]}>
        {title}
      </Text>
      <Text style={style}>{tail}</Text>
    </View>
  );
}

/** Fire's `Separator`: " · " between the parts of the line. */
function Separator(): React.JSX.Element {
  const { width } = useWindowDimensions();
  return (
    <Text
      style={[
        styles.meta,
        {
          fontSize: Math.round((22 * width) / DESIGN_WIDTH),
          color: GUIDE_COLORS.dark.textSecondary,
        },
      ]}
    >
      {" \u00b7 "}
    </Text>
  );
}

const styles = StyleSheet.create({
  strip: { position: "absolute", borderRadius: 4, overflow: "hidden" },
  meta: { ...guideFigures("400") },
});
