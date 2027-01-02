// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { SpokenFocus } from "../layout/SpokenFocus";
import { Text } from "../layout/Text";
import { SET_COLORS, SET_FOCUS, SET_RADIUS } from "../layout/setTheme";
import { SET_TABULAR, setFontFor, type SetWeight } from "../layout/setType";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { MARK_HEIGHT, MARK_WIDTH } from "../guide/ChannelTile";
import { ChannelMark } from "../marks/ChannelMark";
import { markInitialsOf } from "../marks/markInitials";
import {
  ACTION_WORDS,
  chipShown,
  chipSpoken,
  type ChipKey,
  type RowView,
} from "./actionsRow";
import {
  PICKER_WIDTH_DP,
  pickerLeft,
  TrackPickerSheet,
} from "./TrackPickerSheet";
import {
  LABEL_WORDS,
  nextParts,
  nextSpoken,
  showsProgress,
  type BannerLabel,
  type NextProgram,
} from "./bannerLabel";
import { ChromeRim, chromeSurface } from "./chromeSurface";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { minutesLeft } from "./bannerText";
import { oneLine } from "./oneLine";

// The tune banner, as Fire's `CableBanner` and `BannerActions` (feature/live/.../ui, cf592f27, "The set" SPEC 4.5): a strip along the
// bottom of the safe area on the live chrome's ground (`chromeSurface`, night tokens always), a 3 dp progress line along its top, then one
// row: the channel's mark and number, the title, and under it one line of the label (NOW), the episode line, the slot and the minutes left.
// Sizes are Fire's dp at 2x, scaled to the screen. The label (Tuning in, Now, Up next, Programme change) and the "Next" line on the right
// are drawn (`bannerLabel.ts`). The Select banner's row under it is Fire's `ActionsRow`: the Live, Info and Last buttons, then the Audio,
// Subtitles and Version chips and "Converting for this TV", and over it the picker a chip opens (`TrackPickerSheet`). A flip in hand is
// Fire's `ChannelBanner`, a 380 dp bar at the bottom left.

const colors = SET_COLORS.dark;

/** The set's faces over the picture: Plus Jakarta Sans for words and figures, Jost for titles. */
const ui = (weight: SetWeight) => ({
  fontFamily: setFontFor("PlusJakartaSans", weight),
});
const title = (weight: SetWeight) => ({
  fontFamily: setFontFor("Jost", weight),
});
const figures = (weight: SetWeight) => ({ ...ui(weight), ...SET_TABULAR });

/** What the banner shows: the channel, and the programme on it when there is one. */
export interface TuneBannerData {
  readonly channel: number;
  readonly name: string;
  readonly markKey: string | null;
  readonly title: string | null;
  readonly episode: string | null;
  /** `episode` is a film's year: the Info panel leaves it to its details line (Fire `InfoPanel`: `episodeLine` only). */
  readonly filmYear?: true;
  /** "8:00 – 8:30 PM · 22 min left"; null for a slate or off air. */
  readonly meta: string | null;
  /** The line while the buttons are up, where it differs: no "N min in" (Fire `CableBanner`, `banner.actions`). */
  readonly rowMeta?: string;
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

/** Fire's `program_minutes_left` as a screen reader is told it: "22 minutes left". */
function minutesLeftSpoken(
  startMs: number,
  endMs: number,
  nowMs: number,
): string {
  const left = minutesLeft(startMs, endMs, nowMs);
  return `${left} ${left === 1 ? "minute" : "minutes"} left`;
}

/**
 * What a screen reader is told when a banner appears (Fire `BannerText.spoken`): "05 Name, Title, 22 minutes left". A card for what comes
 * next has not begun and a channel with no programme has no slot, so neither says minutes.
 */
export function bannerSpoken(banner: TuneBannerData, nowMs: number): string {
  const channel = `${bannerNumber(banner.channel)} ${banner.name}`;
  const named = banner.title === null ? channel : `${channel}, ${banner.title}`;
  if (
    banner.startMs === null ||
    banner.endMs === null ||
    !showsProgress(banner.label)
  ) {
    return named;
  }
  return `${named}, ${minutesLeftSpoken(banner.startMs, banner.endMs, nowMs)}`;
}

const DESIGN_WIDTH = 1920;

export function TuneBanner(props: {
  readonly banner: TuneBannerData;
  readonly nowMs: number;
  /** The Select banner's row of buttons and chips under a 1 dp rule (Fire `ActionsRow`); null for the tune banner. */
  readonly row?: RowView | null;
  /** A flip has not settled: the channel alone (Fire `LiveState.Choosing`). */
  readonly choosing?: boolean;
}): React.JSX.Element {
  const { banner, nowMs, row = null, choosing = false } = props;
  const insets = useSafeInsets();
  const { width } = useWindowDimensions();
  const s = useMemo(
    () => (px: number) => Math.round((px * width) / DESIGN_WIDTH),
    [width],
  );
  // Fire's `ChannelMark` box, 50 by 28 dp, as the guide's.
  const markBox = useMemo(
    () => ({ width: s(MARK_WIDTH), height: s(MARK_HEIGHT) }),
    [s],
  );
  // Where each chip sits across the strip and how tall the strip is, for the picker over its chip (Fire `chipPlaced`, `onSizeChanged`).
  const [chipX, setChipX] = useState<Partial<Record<ChipKey, number>>>({});
  const [stripHeight, setStripHeight] = useState(0);
  const progress = bannerProgress(banner.startMs, banner.endMs, nowMs);
  const label =
    banner.label === null ? null : LABEL_WORDS[banner.label].toUpperCase();
  const open = row?.picker ?? null;
  // What the focus is on in the row; an open picker says its own.
  const button = row?.buttons.find((b) => b.focused);
  const chip = row?.chips.find((c) => c.focused);
  let under = "";
  if (open === null && button) under = ACTION_WORDS[button.key];
  else if (open === null && chip) under = chipSpoken(chip);
  const place = {
    left: insets.left,
    right: insets.right,
    bottom: insets.bottom,
  };
  const mark = (
    <ChannelMark
      markKey={banner.markKey}
      initials={markInitialsOf(banner.name)}
      box={markBox}
      fontSize={s(24)}
      color={colors.textPrimary}
      tint={GUIDE_COLORS.dark.markTint}
    />
  );
  // Fire `ChannelBanner`: a flip in hand, or a card with no show to name (nothing comes up).
  const channelOnly =
    row === null &&
    (choosing || (banner.title === null && banner.label === null));
  const said = channelOnly
    ? { ...banner, title: null, startMs: null, endMs: null }
    : banner;
  const meta = row === null ? banner.meta : (banner.rowMeta ?? banner.meta);
  // Read once for what is on, so the minute's tick does not announce the banner again.
  const upNext = banner.label === "upNext";
  const spoken = useMemo(
    () => bannerSpoken(said, nowMs),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [banner.channel, banner.name, said.title, said.startMs, said.endMs, upNext],
  );
  if (channelOnly) {
    return (
      <View
        pointerEvents="none"
        accessibilityLiveRegion="polite"
        accessibilityLabel={spoken}
        style={[
          styles.strip,
          {
            left: insets.left,
            bottom: insets.bottom,
            width: s(760),
            minHeight: s(104),
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: s(32),
          },
          chromeSurface(s),
        ]}
      >
        <ChromeRim s={s} />
        {mark}
        <Text
          style={{
            marginLeft: s(24),
            ...oneLine(s(48)),
            ...figures("700"),
            color: colors.textPrimary,
          }}
        >
          {bannerNumber(banner.channel)}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            marginLeft: s(24),
            ...oneLine(s(40)),
            ...title("700"),
            color: colors.textPrimary,
          }}
        >
          {banner.name}
        </Text>
      </View>
    );
  }
  return (
    <>
      <View
        pointerEvents="none"
        onLayout={(e) => setStripHeight(e.nativeEvent.layout.height)}
        style={[
          styles.strip,
          {
            ...place,
            minHeight: row === null ? s(136) : s(236),
            padding: s(2),
          },
          chromeSurface(s),
        ]}
      >
        {/* A card for what comes next has not begun: a blank 2 dp where the line would be (Fire). */}
        {/* The line is its own node outside the live region (Fire `ProgressLine`), so the minute's tick announces nothing. */}
        <View
          {...(showsProgress(banner.label) &&
            banner.startMs !== null &&
            banner.endMs !== null && {
              accessible: true,
              role: "progressbar",
              "aria-valuemin": 0,
              "aria-valuemax": 100,
              "aria-valuenow": Math.round(progress * 100),
              "aria-label": minutesLeftSpoken(
                banner.startMs,
                banner.endMs,
                nowMs,
              ),
            })}
          style={{ height: s(6), backgroundColor: colors.seam }}
        >
          {showsProgress(banner.label) && (
            <View
              style={{
                height: s(6),
                width: `${Math.round(progress * 100)}%`,
                backgroundColor: colors.jadeProgress,
              }}
            />
          )}
        </View>
        <View
          accessibilityLiveRegion="polite"
          accessibilityLabel={spoken}
          style={{
            flexDirection: "row",
            alignItems: "center",
            minHeight: s(124),
            paddingHorizontal: s(32),
          }}
        >
          {mark}
          <Text
            style={{
              marginLeft: s(20),
              ...oneLine(s(32)),
              ...figures("500"),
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
                ...oneLine(s(32)),
                ...ui("500"),
                color: colors.textSecondary,
              }}
            >
              {banner.name}
            </Text>
          )}
          <View
            style={{ flex: 1, marginLeft: s(28), justifyContent: "center" }}
          >
            {banner.title !== null && (
              <Text
                numberOfLines={1}
                style={{
                  ...oneLine(s(44)),
                  ...title("700"),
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
                      ...oneLine(s(32)),
                      fontFamily: "SpaceMono-Bold",
                      letterSpacing: s(32) * 0.13,
                      color: colors.coralPilot,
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
                        ...oneLine(s(28)),
                        color: colors.textSecondary,
                        flexShrink: 1,
                      },
                    ]}
                  >
                    {banner.episode}
                  </Text>
                )}
                {meta !== null && <Separator />}
                {meta !== null && (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.meta,
                      { ...oneLine(s(28)), color: colors.textSecondary },
                    ]}
                  >
                    {meta}
                  </Text>
                )}
              </View>
            )}
          </View>
          {banner.next !== null && <NextLine next={banner.next} s={s} />}
        </View>
        {row !== null && (
          <>
            <View style={{ height: s(2), backgroundColor: colors.seam }} />
            <View
              accessibilityLabel="Channel actions"
              style={{
                flexDirection: "row",
                alignItems: "center",
                minHeight: s(98),
                paddingHorizontal: s(32),
                columnGap: s(12),
              }}
            >
              {row.buttons.map(({ key, focused }) => (
                <ActionButton key={key} focused={focused} s={s}>
                  {ACTION_WORDS[key]}
                </ActionButton>
              ))}
              {row.chips.length > 0 && (
                <View
                  style={{
                    width: s(2),
                    height: s(32),
                    backgroundColor: colors.seam,
                  }}
                />
              )}
              {row.chips.map((chip) => (
                <View
                  key={chip.key}
                  onLayout={(e) => {
                    const x = e.nativeEvent.layout.x;
                    setChipX((was) =>
                      was[chip.key] === x ? was : { ...was, [chip.key]: x },
                    );
                  }}
                >
                  <ActionButton
                    chip
                    // The picker holds the one amber focus while it is open.
                    focused={chip.focused && open === null}
                    selected={chip.focused}
                    s={s}
                    button={chip.focusable}
                    description={chipSpoken(chip)}
                    value={chipShown(chip)}
                  >
                    {chip.name}
                  </ActionButton>
                </View>
              ))}
              {row.transcoding && (
                <Text
                  numberOfLines={1}
                  style={{
                    flex: 1,
                    textAlign: "right",
                    ...oneLine(s(24)),
                    ...ui("500"),
                    color: colors.textSecondary,
                  }}
                >
                  Converting for this TV
                </Text>
              )}
            </View>
          </>
        )}
        <ChromeRim s={s} />
      </View>
      {row !== null && <SpokenFocus words={under} />}
      {open !== null && (
        <TrackPickerSheet
          picker={open}
          s={s}
          left={pickerLeft(
            insets.left + s(2) + (chipX[open.kind] ?? 0),
            insets.left,
            width - insets.right,
            s(PICKER_WIDTH_DP * 2),
          )}
          bottom={insets.bottom + stripHeight + s(8)}
        />
      )}
    </>
  );
}

/**
 * A button of the row, in the set's focus grammar (Fire `ActionButton`): the `panel` fill, and focused the amber fill, a 2 dp amber rim
 * inside the bounds and a lamp bar. A chip is closer set and smaller, adds its value after its name and a chevron when it opens a picker;
 * one with nothing to choose from (`button` false) is secondary text and takes no focus (Fire `Chip`).
 */
function ActionButton(props: {
  readonly children: string;
  readonly focused: boolean;
  /** What a screen reader is told, where it differs from what is lit. */
  readonly selected?: boolean;
  readonly s: (px: number) => number;
  readonly chip?: boolean;
  readonly button?: boolean;
  readonly value?: string;
  readonly description?: string;
}): React.JSX.Element {
  const {
    children,
    focused,
    selected = focused,
    s,
    chip = false,
    button = true,
    value,
    description,
  } = props;
  const ink = button ? colors.textPrimary : colors.textSecondary;
  // 12 sp for a chip, so the widest row fits; else 14 sp.
  const size = s(chip ? 24 : 28);
  return (
    <View
      accessible
      accessibilityRole={button ? "button" : undefined}
      accessibilityLabel={description}
      accessibilityState={{ selected }}
      style={{
        minHeight: s(button ? 64 : 56),
        minWidth: button ? s(88) : undefined,
        paddingHorizontal: s(chip ? 16 : 24),
        borderRadius: s(SET_RADIUS.banner * 2),
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: !button
          ? "transparent"
          : focused
            ? colors.focusFill
            : colors.panel,
      }}
    >
      {button && focused && <FocusMarks s={s} />}
      <Text
        numberOfLines={1}
        style={{ ...oneLine(size), ...ui("600"), color: ink }}
      >
        {children}
      </Text>
      {value !== undefined && (
        <Text
          numberOfLines={1}
          style={{
            marginLeft: s(12),
            ...oneLine(size),
            ...ui("500"),
            color: ink,
          }}
        >
          {value}
        </Text>
      )}
      {value !== undefined && button && (
        // Fire's "⌃": drawn, so no font has to have the glyph.
        <View
          style={{
            width: s(12),
            height: s(12),
            marginLeft: s(12),
            marginTop: s(6),
            borderTopWidth: 2,
            borderLeftWidth: 2,
            borderColor: ink,
            transform: [{ rotate: "45deg" }],
          }}
        />
      )}
    </View>
  );
}

/** The amber rim and lamp bar of the focused button, drawn over it so a move never shifts it. */
function FocusMarks({ s }: { readonly s: (px: number) => number }) {
  const outline = s(SET_FOCUS.outlineWidth * 2);
  return (
    <>
      <View
        testID="banner-focus"
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: s(SET_RADIUS.banner * 2),
            borderWidth: outline,
            borderColor: colors.focusAmber,
          },
        ]}
      />
      <View pointerEvents="none" style={[styles.lamp, { left: outline }]}>
        <View
          style={{
            width: s(SET_FOCUS.lampWidth * 2),
            height: s(32),
            borderRadius: s(SET_FOCUS.lampRadius * 2),
            backgroundColor: colors.focusAmber,
          }}
        />
      </View>
    </>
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
    ...oneLine(props.s(28)),
    ...ui("400"),
    color: colors.textSecondary,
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
          ...oneLine(Math.round((28 * width) / DESIGN_WIDTH)),
          color: colors.textSecondary,
        },
      ]}
    >
      {" \u00b7 "}
    </Text>
  );
}

const styles = StyleSheet.create({
  strip: { position: "absolute", overflow: "hidden" },
  meta: figures("400"),
  lamp: { position: "absolute", top: 0, bottom: 0, justifyContent: "center" },
});
