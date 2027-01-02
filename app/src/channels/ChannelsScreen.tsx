// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { addBackListener, unlessOpening } from "../stan/openingGate";
import type { ChannelDay, ChannelEdit } from "@stationbreak/core";
import { valueEquals } from "@stationbreak/core";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AccessibilityInfo,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  type ViewProps,
  type ViewStyle,
  View,
} from "react-native";
import { Text } from "../layout/Text";
import { BandFlag } from "../layout/BandFlag";
import { setFontFor } from "../layout/setType";
import { setupType } from "../layout/typography";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import {
  channelsKey,
  bandFlagText,
  groupFlagText,
  groupSpokenText,
  HOUSEHOLD_FOCUS,
  NEW_FOCUS,
  numberBandOf,
  type NumberBand,
  openChannels,
  rereadChannels,
  rowNote,
  rowStatus,
  stripeBandOf,
  type ChannelKey,
  type ChannelRow,
  type ChannelsContext,
  type ChannelsScreen as ChannelsScreenState,
  NEWER_APP_LINE,
} from "./channelsModel";
import { ChannelPropertiesSheet } from "./ChannelPropertiesSheet";
import type { ChannelLibrary } from "./channelSources";
import type { Describe } from "../guide/holdings";
import { useOkRepeat } from "../guide/okRepeat";
import { dpUnit } from "../layout/designScale";
import { useGuideColors } from "../layout/GuideThemeContext";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { pictureRect } from "../layout/pictureRect";
import { PictureSurround } from "./PictureSurround";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import {
  paletteFor,
  useChannelsPalette,
  type ChannelsPalette,
} from "./channelsPalette";
import { ChannelMark } from "../marks/ChannelMark";
import { markInitialsOf } from "../marks/markInitials";
import { MARK_FONT, MARK_HEIGHT, MARK_WIDTH } from "../guide/ChannelTile";
import type { ViewerChoices } from "./viewerChoices";
import {
  focusSpeech,
  householdHint,
  panelLabels,
  panelTitle,
  rowWith,
} from "./channelsSpeech";

// The Channels screen's view (spec 21; issue #89, part 3b-3): the pure model of app/src/channels/channelsModel.ts
// drawn on a dark full screen, with the remote's keys fed into it. Every decision lives in the model; this file only
// paints the screen it hands back and carries out the effects it asks for.
//
// Keys are model-driven, as in the guide (app/src/guide/Guide.tsx): one handler and one focused row, so the focus
// cannot land on something that is not drawn. The ref holding the latest screen keeps a key press from reading a
// stale one when two presses land in the same tick. Sizes are written for a 1920-wide screen and scaled by the real
// width. Nothing here logs.

export interface ChannelsScreenProps {
  readonly ctx: ChannelsContext;
  readonly choices: ViewerChoices;
  readonly onSave: (choices: ViewerChoices, edit: ChannelEdit) => void;
  /** The viewer asked to copy this built-in (`ctx.canCopy`). */
  readonly onCopy?: (channelId: string) => void;
  /** The viewer picked New channel (`ctx.canCopy`). */
  readonly onNew?: () => void;
  /** The viewer asked to edit this channel of their own (`ctx.canCopy`). */
  readonly onEdit?: (channelId: string) => void;
  /** The row to start on. */
  readonly focus?: string | null;
  readonly onReset: () => void;
  /** The "Use my collections" switch was turned (Fire `HouseholdLine`). */
  readonly onHousehold: (on: boolean) => void;
  readonly onWatch: (channelId: string) => void;
  readonly onClose: () => void;
  /** A line under the title (Fire's note line: the could-not-be-saved warning), in the secondary text colour; none when null. */
  readonly notice?: string | null;
  /** Why nothing may be changed, said under the title (Fire's read-only lineup); null or omitted when it may. */
  readonly readOnly?: string | null;
  /** A reset is being planned (Fire `choosing`): the line says so; a row's panel still opens, and OK changes nothing. */
  readonly choosing?: boolean;
  /** A builder asked for is still being made ready (Fire `gettingReady`): the line says so. */
  readonly gettingReady?: boolean;
  /** The focus has moved, or the properties sheet opened or closed. */
  readonly onMoved?: () => void;
  /** Where the focus went meanwhile, so the list drawn again on the new plan can start there. */
  readonly onChoosingFocus?: (focus: string) => void;
  /** A row's actions were opened, which takes the last save warning down (Fire's `select`). */
  readonly onSelectRow?: () => void;
  /** Open on this channel's properties sheet alone, over what is behind (the guide's About). */
  readonly about?: string | null;
  /** Today's days and the programmes' names, for the sheet's "What it holds" and the names of its sources. */
  readonly days?: () => readonly ChannelDay[];
  readonly describe?: Describe;
  readonly library?: ChannelLibrary;
}

const DESIGN_WIDTH = 1920;
/** The ring of the focus: 3 dp on the Fire, 6 px at the design width (Fire `FocusStyle.OutlineWidth`). */
const RING = 4;
const RESTING_BORDER = 1.5;
/** The stripe of a row's band: 3 dp wide, 4 dp in from the row's edge (Fire `STRIPE_WIDTH`, `STRIPE_INSET`). */
const STRIPE_WIDTH = 6;
const STRIPE_INSET = 8;
const HEADS_UP =
  "The more channels you switch on, the longer the guide takes to get ready.";

/** About the height of a row, before scaling (Fire: a 24 sp line in 4 dp of padding); sizes the list's draw distance. */
const ITEM_HEIGHT = 64;
/** Fire's `PanelGap`, 16 dp: between the list and the picture's column, and between the picture and the panel. */
const PANEL_GAP = 32;
/** How much of a dimmed (unavailable) row's number, mark and name shows through (Fire `DIMMED_ALPHA`). */
const DIMMED_ALPHA = 0.7;

/** The design-to-screen scale, the guide's `s()`. */
function scaleFor(width: number): (px: number) => number {
  return (px) => Math.round((px * width) / DESIGN_WIDTH);
}

/** The key of a remote event, or null for one this screen does not read. Back comes through the back handler. */
function channelKeyOf(eventType: string): ChannelKey | null {
  switch (eventType) {
    case "up":
      return "up";
    case "down":
      return "down";
    case "left":
      return "left";
    case "right":
      return "right";
    case "select":
      return "OK";
    default:
      return null;
  }
}

// --- the items of the list --------------------------------------------------------------------------------------------

/** One item of the list: a group heading, a channel row, or the Reset channels row that closes it. */
type ListItem =
  | {
      readonly kind: "heading";
      readonly key: string;
      readonly title: string;
      readonly spoken: string;
    }
  | {
      readonly kind: "band";
      readonly key: string;
      readonly band: NumberBand;
    }
  | { readonly kind: "channel"; readonly key: string; readonly row: ChannelRow }
  | { readonly kind: "reset"; readonly key: string }
  | { readonly kind: "household"; readonly key: string }
  | { readonly kind: "new"; readonly key: string };

/** The list of `rows`: a flag before each group, a band flag where the band changes inside it (Fire `linesOf`), every row, then Reset channels. */
function itemsOf(rows: readonly ChannelRow[], canCreate: boolean): ListItem[] {
  const items: ListItem[] = [{ kind: "household", key: "household" }];
  if (canCreate) items.push({ kind: "new", key: NEW_FOCUS });
  let group: string | null = null;
  let band: NumberBand | null = null;
  for (const row of rows) {
    if (row.group !== group) {
      const count = rows.filter((r) => r.group === row.group).length;
      items.push({
        kind: "heading",
        key: `heading:${row.group}`,
        title: groupFlagText(row.group, count),
        spoken: groupSpokenText(row.group, count),
      });
      group = row.group;
      band = null;
    }
    const now = numberBandOf(row.number);
    if (now !== null && now !== band) {
      band = now;
      items.push({ kind: "band", key: `band:${row.group}:${now}`, band: now });
    }
    items.push({ kind: "channel", key: `row:${row.id}`, row });
  }
  items.push({ kind: "reset", key: "reset" });
  return items;
}

/** Where the focused thing stands in the items: the Reset channels row, or the channel row with the focused ID. */
function indexOfFocus(items: readonly ListItem[], focus: string): number {
  const at = items.findIndex((item) => {
    if (focus === "reset") return item.kind === "reset";
    if (focus === HOUSEHOLD_FOCUS) return item.kind === "household";
    if (focus === NEW_FOCUS) return item.kind === "new";
    return item.kind === "channel" && item.row.id === focus;
  });
  return at < 0 ? 0 : at;
}

// Fire's tv-material slots, in sp (size, line, tracking), each sp two design pixels.
const TYPE = {
  bodyLarge: [16, 24, 0.5],
  bodyMedium: [14, 20, 0.2],
  titleMedium: [16, 24, 0.2],
  headlineMedium: [28, 36, 0],
  // `channelsSecondaryLine`: bodyMedium at 16 on 24.
  secondary: [16, 24, 0.2],
} as const;

function typeOf(slot: keyof typeof TYPE, s: (px: number) => number) {
  const [size, line, tracking] = TYPE[slot];
  return {
    // Fire's `ProvideSetTypography`: Jost for the large figures, Plus Jakarta Sans for the rest, at each slot's weight.
    fontFamily:
      slot === "headlineMedium"
        ? setFontFor("Jost", "400")
        : setFontFor("PlusJakartaSans", slot === "titleMedium" ? "500" : "400"),
    fontSize: s(size * 2),
    lineHeight: s(line * 2),
    // Not rounded: a whole pixel would be far off at a fifth of a dp.
    letterSpacing: tracking * (s(2000) / 1000),
  };
}

// --- drawing the list -------------------------------------------------------------------------------------------------

/**
 * Fire's `setRowFocus` round a line: at rest a faint fill in a seam border; under the focus the amber fill and a 2 dp
 * amber outline. The border and padding add up to the same either way, so a move never shifts anything: Fire's padding
 * is 12 dp across and `vertical` dp down.
 */
function focusStyle(
  palette: ChannelsPalette,
  s: (px: number) => number,
  focused: boolean,
  vertical: number,
) {
  const border = s(focused ? RING : RESTING_BORDER);
  return {
    borderRadius: s(14),
    borderWidth: border,
    borderColor: focused ? palette.ring : palette.line,
    backgroundColor: focused ? palette.fill : palette.rest,
    paddingHorizontal: s(24) - border,
    paddingVertical: Math.max(0, s(vertical * 2) - border),
  };
}

/** A box in `focusStyle`, with Fire's lamp bar (3 by 23 dp) at the left inside the outline while it has the focus. */
function RowBox(props: {
  readonly focused: boolean;
  readonly s: (px: number) => number;
  readonly vertical: number;
  readonly style?: ViewStyle;
  readonly onLayout?: ViewProps["onLayout"];
  readonly children: React.ReactNode;
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const { focused, s, vertical } = props;
  return (
    <View
      style={[props.style, focusStyle(palette, s, focused, vertical)]}
      onLayout={props.onLayout}
    >
      {focused && (
        <View
          testID="lamp"
          style={{
            position: "absolute",
            left: 0,
            top: "50%",
            marginTop: -s(23),
            width: s(6),
            height: s(46),
            borderRadius: s(3),
            backgroundColor: palette.ring,
          }}
        />
      )}
      {props.children}
    </View>
  );
}

/** A group's flag (Fire `HeadingLine`): a 1 dp rule, then the name in capitals and how many channels it holds, in the teletype. */
const HeadingLine = React.memo(function HeadingLine(props: {
  readonly title: string;
  readonly spoken: string;
  readonly s: (px: number) => number;
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const { title, spoken, s } = props;
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={spoken}
      style={{ paddingHorizontal: s(24) }}
    >
      <View style={{ height: s(2), backgroundColor: palette.line }} />
      <Text
        numberOfLines={1}
        style={{
          marginTop: s(16),
          marginBottom: s(8),
          fontSize: s(20),
          lineHeight: s(32),
          fontFamily: "SpaceMono-Bold",
          letterSpacing: s(20) * 0.13,
          color: palette.dim,
        }}
      >
        {title}
      </Text>
    </View>
  );
});

/** A number band's flag inside a group (Fire `BandLine`): a dot in the band's accent, then "TOTS \u00b7 1-33" in the teletype. */
const BandLine = React.memo(function BandLine(props: {
  readonly band: NumberBand;
  readonly s: (px: number) => number;
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const { band, s } = props;
  return (
    <View
      accessibilityRole="header"
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingLeft: s(24),
        paddingTop: s(12),
        paddingBottom: s(4),
      }}
    >
      <BandFlag
        lineHeight={s(32)}
        text={bandFlagText(band)}
        accent={palette.band[band]}
        color={palette.dim}
        s={s}
      />
    </View>
  );
});

/** One channel row: its number (or a dash while it has none), its name, and why it has nothing to air under it. */
const ChannelLine = React.memo(function ChannelLine(props: {
  readonly row: ChannelRow;
  readonly focused: boolean;
  readonly s: (px: number) => number;
}): React.JSX.Element {
  const tint = useGuideColors().markTint;
  const palette = useChannelsPalette();
  const styles = useThemedStyles(stylesFor);
  const { row, focused, s } = props;
  const markBox = useMemo(() => ({ width: s(80), height: s(44) }), [s]);
  const status = rowStatus(row);
  const note = rowNote(row);
  // Only the number, the mark and the name are dimmed for a row with a reason: the reason stays at full strength so it can be read
  // (Fire `DIMMED_ALPHA`).
  const dim = status !== "" ? { opacity: DIMMED_ALPHA } : null;
  const stripe = stripeBandOf(row.number);
  return (
    <RowBox focused={focused} s={s} vertical={4} style={styles.line}>
      {stripe !== null && (
        // Inside the border: the inset is measured from the card's outer edge.
        <View
          style={{
            position: "absolute",
            left: s(STRIPE_INSET) - s(focused ? RING : RESTING_BORDER),
            top: s(STRIPE_INSET) - s(focused ? RING : RESTING_BORDER),
            bottom: s(STRIPE_INSET) - s(focused ? RING : RESTING_BORDER),
            width: s(STRIPE_WIDTH),
            backgroundColor: palette.band[stripe],
          }}
        />
      )}
      <Text
        style={[
          dim,
          {
            minWidth: s(72),
            marginRight: s(20),
            ...typeOf("bodyLarge", s),
            color: palette.text,
          },
        ]}
      >
        {row.number === null ? "\u2014" : String(row.number)}
      </Text>
      {/* Fire's ChannelsList RowLine: the initials are markInitialsOf(row.name) per row, not the guide's unique-per-band
            assignInitials. The box is Fire's 40 by 22 dp row mark (the guide's tile is 50 by 28); 2x for density 2. */}
      <View style={[dim, { marginRight: s(20) }]}>
        <ChannelMark
          markKey={row.markKey}
          initials={markInitialsOf(row.name)}
          box={markBox}
          fontSize={s(24)}
          color={palette.text}
          tint={tint}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[dim, { ...typeOf("bodyLarge", s), color: palette.text }]}>
          {row.labels === "" ? row.name : `${row.name}  ${row.labels}`}
        </Text>
        {[status, note].map(
          (line) =>
            line !== "" && (
              <Text
                key={line}
                style={{ ...typeOf("secondary", s), color: palette.dim }}
              >
                {line}
              </Text>
            ),
        )}
      </View>
    </RowBox>
  );
});

/**
 * "Use my collections", the switch at the top of the list (Fire `HouseholdLine`): the label, the state at the row's end, and the
 * hint with the time a change starts.
 */
const HouseholdLine = React.memo(function HouseholdLine(props: {
  readonly on: boolean;
  readonly changesAtMs: number;
  readonly focused: boolean;
  readonly s: (px: number) => number;
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const styles = useThemedStyles(stylesFor);
  const { on, changesAtMs, focused, s } = props;
  const label = { ...typeOf("bodyLarge", s), color: palette.text };
  return (
    <RowBox focused={focused} s={s} vertical={8} style={styles.column}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {/* The label takes the room the state leaves, so the two never run together. */}
        <Text style={[label, { flex: 1 }]}>Use my collections</Text>
        <Text
          style={[label, { fontFamily: setFontFor("PlusJakartaSans", "700") }]}
        >
          {on ? "On" : "Off"}
        </Text>
      </View>
      {/* The hint wraps inside the row (Fire's own wraps): it is longer than the list is wide. */}
      <Text style={{ ...typeOf("bodyMedium", s), color: palette.dim }}>
        {householdHint(changesAtMs)}
      </Text>
    </RowBox>
  );
});

// A line of the list that does something: New channel, Reset channels.
const ActionLine = React.memo(function ActionLine(props: {
  readonly text: string;
  readonly focused: boolean;
  readonly s: (px: number) => number;
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const { focused, s } = props;
  return (
    <RowBox focused={focused} s={s} vertical={8}>
      <Text style={{ ...typeOf("bodyLarge", s), color: palette.text }}>
        {props.text}
      </Text>
    </RowBox>
  );
});

// --- drawing a panel --------------------------------------------------------------------------------------------------

/**
 * The panel over the list: a row's actions, the consent question, the swap question, the number picker, or the reset
 * question. The choice at `screen.choice` carries the focus; the number picker highlights the digit at `picker.at`.
 */
function PanelView(props: {
  readonly screen: ChannelsScreenState;
  readonly s: (px: number) => number;
  /** Where the panel stands: the column under the picture. */
  readonly place: ViewStyle;
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const styles = useThemedStyles(stylesFor);
  const { screen, s, place } = props;
  const tint = useGuideColors().markTint;
  const markBox = useMemo(
    () => ({ width: s(MARK_WIDTH), height: s(MARK_HEIGHT) }),
    [s],
  );
  // The actions and number panels are about one channel: its mark stands before its name.
  const channel =
    screen.panel?.kind === "actions" || screen.panel?.kind === "number"
      ? rowWith(screen, screen.panel.id)
      : null;
  // Fire's `ChoiceList`: the choices scroll under the head where the panel cannot hold them all, the focused one in view.
  const list = useRef<ScrollView>(null);
  const boxes = useRef<{ y: number; height: number }[]>([]);
  const viewport = useRef(0);
  const offset = useRef(0);
  const keepVisible = useCallback(() => {
    const box = boxes.current[screen.choice];
    if (box === undefined || viewport.current === 0) return;
    const bottom = box.y + box.height;
    let to = offset.current;
    if (box.y < to) to = box.y;
    else if (bottom > to + viewport.current) to = bottom - viewport.current;
    if (to === offset.current) return;
    offset.current = to;
    list.current?.scrollTo({ y: to, animated: false });
  }, [screen.choice]);
  useEffect(keepVisible, [keepVisible]);
  const picker = screen.picker;
  const showingPicker =
    screen.panel !== null && screen.panel.kind === "number" && picker !== null;
  const title = panelTitle(screen);
  // Fire's `ChannelsPanelView`: a column on the page's ground, 16 dp of padding and 8 dp between its parts.
  return (
    <View style={place}>
      <View
        style={[styles.panel, { flexShrink: 1, padding: s(32), rowGap: s(16) }]}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            columnGap: s(24),
          }}
        >
          {channel !== null && (
            <ChannelMark
              markKey={channel.markKey}
              initials={markInitialsOf(channel.name)}
              box={markBox}
              fontSize={s(MARK_FONT)}
              color={palette.text}
              tint={tint}
            />
          )}
          <Text
            style={{
              flexShrink: 1,
              ...typeOf("titleMedium", s),
              color: palette.text,
            }}
          >
            {title}
          </Text>
        </View>
        {screen.panel?.kind === "actions" && channel?.newerApp === true && (
          <Text
            style={{
              ...typeOf("bodyMedium", s),
              color: palette.dim,
            }}
          >
            {NEWER_APP_LINE}
          </Text>
        )}
        {showingPicker && picker !== null ? (
          <View style={{ flexDirection: "row", columnGap: s(16) }}>
            {picker.digits.map((digit, at) => (
              <RowBox
                key={at}
                focused={at === picker.at}
                s={s}
                vertical={0}
                style={{
                  width: s(96),
                  height: s(128),
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    ...typeOf("headlineMedium", s),
                    color: palette.text,
                  }}
                >
                  {String(digit)}
                </Text>
              </RowBox>
            ))}
          </View>
        ) : (
          <ScrollView
            ref={list}
            style={{ flexGrow: 0, flexShrink: 1 }}
            contentContainerStyle={{ rowGap: s(16) }}
            showsVerticalScrollIndicator={false}
            onLayout={(e) => {
              viewport.current = e.nativeEvent.layout.height;
              keepVisible();
            }}
          >
            {panelLabels(screen).map((label, at) => (
              <RowBox
                key={`${at}:${label}`}
                focused={at === screen.choice}
                s={s}
                vertical={8}
                onLayout={(e) => {
                  boxes.current[at] = e.nativeEvent.layout;
                  keepVisible();
                }}
              >
                <Text
                  style={{ ...typeOf("bodyLarge", s), color: palette.text }}
                >
                  {label}
                </Text>
              </RowBox>
            ))}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

// Fire's `NoteLine`: tv-material's bodyMedium, 14 sp on 20 with 0.2 sp tracking.
const noteType = (width: number) => {
  const s = scaleFor(width);
  return {
    fontFamily: setFontFor("PlusJakartaSans", "400"),
    fontSize: s(28),
    lineHeight: s(40),
    letterSpacing: 0.2 * dpUnit(width),
  };
};

const GETTING_READY = "Getting your channels ready";

// --- the screen -------------------------------------------------------------------------------------------------------

export function ChannelsScreen(props: ChannelsScreenProps): React.JSX.Element {
  const palette = useChannelsPalette();
  const styles = useThemedStyles(stylesFor);
  const {
    ctx,
    onSave,
    onReset,
    onHousehold,
    onWatch,
    onClose,
    onCopy,
    onEdit,
    onNew,
  } = props;
  const {
    readOnly = null,
    onSelectRow,
    choosing = false,
    onChoosingFocus,
    gettingReady = false,
    onMoved,
  } = props;
  const { width, height } = useWindowDimensions();
  const s = useMemo(() => scaleFor(width), [width]);
  // The title, its note lines and the list keep to the safe area of the viewer's screen fit.
  const insets = useSafeInsets();

  const [screen, setScreen] = useState<ChannelsScreenState>(() =>
    openChannels(
      ctx,
      props.choices,
      readOnly !== null,
      props.about,
      props.focus,
    ),
  );
  // A context that moved on is followed here and kept, so the next press reads what is on screen.
  const [readFrom, setReadFrom] = useState(ctx);
  if (readFrom !== ctx) {
    setReadFrom(ctx);
    setScreen((now) => rereadChannels(now, ctx));
  }
  // The handler always reads the screen of the last press, never one from a render it has not seen yet.
  const latest = useRef(screen);
  latest.current = screen;

  // Found once per channel asked about: the days may have to be built.
  const daysRef = useRef(props.days);
  daysRef.current = props.days;
  // Only a channel that is on has a day to tell of (Fire: no holdings for one that is off).
  const dayOf =
    screen.rows[screen.rowIndex.get(screen.about ?? "") ?? -1]?.group === "on"
      ? screen.about
      : null;
  const source = screen.lineup.channels.find(
    (c) => c.id.value === dayOf,
  )?.source;
  // A day planned from what the channel played before a save is not told beside its new rules: the sheet waits for the
  // replan's, which arrives with a new `ctx`. `source` holds the channel's rules whole, so any change to them counts.
  const sheetDay = useMemo(() => {
    const day = daysRef.current?.().find((d) => d.channel.id.value === dayOf);
    return day !== undefined && valueEquals(day.channel.source, source)
      ? day
      : undefined;
    // `ctx` is not read: it changes when a replan lands, and `days` then has new ones to give.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayOf, source, ctx]);
  // The focus is the screen's own, so a screen reader is told each place it moves to (Fire `announcingFocus`).
  const speech = focusSpeech(screen, Number(ctx.boundaryMs));
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(speech);
  }, [speech]);
  const sheetScroll = useRef<((down: boolean) => void) | null>(null);
  const press = useCallback(
    (key: ChannelKey) => {
      const out = channelsKey(latest.current, key, ctx);
      // While a reset plans a row's actions open as ever, but nothing is changed, watched or left until the new plan is
      // in (Fire `submit` while `choosing`).
      if (
        choosing &&
        key === "OK" &&
        out.effects.some((effect) => effect.kind !== "scrollSheet")
      )
        return;
      if (latest.current.panel === null && out.screen.panel?.kind === "actions")
        onSelectRow?.();
      if (
        out.screen.focus !== latest.current.focus ||
        out.screen.about !== latest.current.about
      )
        onMoved?.();
      latest.current = out.screen;
      setScreen(out.screen);
      if (choosing) onChoosingFocus?.(out.screen.focus);
      for (const effect of out.effects) {
        if (effect.kind === "save") onSave(effect.choices, effect.edit);
        else if (effect.kind === "reset") onReset();
        else if (effect.kind === "household") onHousehold(effect.on);
        else if (effect.kind === "watch") onWatch(effect.channelId);
        else if (effect.kind === "scrollSheet") {
          sheetScroll.current?.(effect.down);
        } else if (effect.kind === "copy") onCopy?.(effect.channelId);
        else if (effect.kind === "edit") onEdit?.(effect.channelId);
        else if (effect.kind === "new") onNew?.();
        else onClose();
      }
    },
    [
      ctx,
      choosing,
      onChoosingFocus,
      onSave,
      onReset,
      onHousehold,
      onWatch,
      onClose,
      onCopy,
      onEdit,
      onNew,
      onSelectRow,
      onMoved,
    ],
  );

  // The guide asked about a channel that is no longer there: end the screen (Fire `ChannelsDestination`), never the list.
  const gone = props.about != null && !screen.toGuide;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  // D-pad and Select from the remote. Only a press counts, not the release (eventKeyAction 1), and a held OK only once:
  // from the guide, the press that opened the sheet may still be down.
  const okRepeat = useOkRepeat(props.about != null);
  useTVEventHandler(
    unlessOpening((event) => {
      const key = channelKeyOf(event.eventType);
      const released = event.eventKeyAction === 1;
      if (okRepeat(key === "OK", released) || released) return;
      if (key !== null) press(key);
    }),
  );
  // Back goes through the platform's back handler, which this consumes so the app does not exit under the screen.
  useEffect(() => {
    const sub = addBackListener(() => {
      press("back");
      return true;
    });
    return () => sub.remove();
  }, [press]);

  const items = useMemo(
    () => itemsOf(screen.rows, screen.canCopy),
    [screen.rows, screen.canCopy],
  );
  const focusIndex = useMemo(
    () => indexOfFocus(items, screen.focus),
    [items, screen.focus],
  );

  // Keep the focused item in the middle of the list, so a move never lands off the edge of what is drawn.
  const listRef = useRef<FlashListRef<ListItem>>(null);
  useEffect(() => {
    const list = listRef.current;
    if (list === null) return;
    // The item may not be laid out yet; the next move scrolls to it.
    try {
      list
        .scrollToIndex({
          index: focusIndex,
          viewPosition: 0.5,
          animated: false,
        })
        .catch(() => undefined);
    } catch {
      // As above.
    }
  }, [focusIndex]);

  // Rows are memoised, so a move redraws only the row losing focus and the row gaining it.
  const focus = screen.focus;
  const renderItem = useCallback(
    ({ item }: { item: ListItem }): React.JSX.Element => {
      if (item.kind === "heading")
        return <HeadingLine title={item.title} spoken={item.spoken} s={s} />;
      if (item.kind === "band") return <BandLine band={item.band} s={s} />;
      if (item.kind === "household") {
        return (
          <HouseholdLine
            on={screen.household}
            changesAtMs={Number(ctx.boundaryMs)}
            focused={focus === HOUSEHOLD_FOCUS}
            s={s}
          />
        );
      }
      if (item.kind === "reset") {
        return (
          <ActionLine text="Reset channels" focused={focus === "reset"} s={s} />
        );
      }
      if (item.kind === "new") {
        return (
          <ActionLine text="New channel" focused={focus === NEW_FOCUS} s={s} />
        );
      }
      return (
        <ChannelLine row={item.row} focused={item.row.id === focus} s={s} />
      );
    },
    [focus, s, screen.household, ctx.boundaryMs],
  );

  // The picture keeps its place in the top-right (Fire's `pictureHole`): the list is the band to its left, the open panel is under it,
  // and the page colour fills the rest, so the live picture shows only through the hole.
  const hole = pictureRect(width, insets);
  const gap = s(PANEL_GAP);
  const listWidth = Math.max(0, hole.left - gap);
  const underTop = hole.top + hole.height;
  const panelPlace: ViewStyle = {
    position: "absolute",
    left: hole.left,
    top: underTop + gap,
    right: insets.right,
    maxHeight: Math.max(0, height - underTop - gap - insets.bottom),
  };

  const overlays = (
    <>
      {screen.about !== null && (
        <ChannelPropertiesSheet
          screen={screen}
          day={sheetDay}
          describe={props.describe}
          library={props.library}
          scroll={sheetScroll}
          notes={[
            readOnly,
            props.notice,
            screen.message,
            gettingReady ? GETTING_READY : null,
          ]}
          s={s}
          choiceBox={(focused, line) => (
            <RowBox focused={focused} s={s} vertical={6}>
              {line}
            </RowBox>
          )}
        />
      )}
      {(screen.panel !== null || screen.confirmingReset) && (
        <PanelView
          key={screen.panel?.kind ?? "reset"}
          screen={screen}
          s={s}
          place={panelPlace}
        />
      )}
    </>
  );
  if (gone) return <View />;
  if (screen.toGuide) {
    return (
      <View style={styles.fill} accessible={false} pointerEvents="box-none">
        {overlays}
      </View>
    );
  }

  return (
    <View style={styles.fill} accessible={false} pointerEvents="box-none">
      {/* The page colour round the hole: the strips above, right of and under the picture. */}
      <PictureSurround color={palette.scrim} />
      <View
        style={[
          styles.ground,
          // Fire's column ends at the safe area's bottom, the list with it.
          {
            left: 0,
            top: 0,
            width: listWidth,
            bottom: 0,
            paddingBottom: insets.bottom,
          },
        ]}
      >
        <View
          style={{
            paddingLeft: insets.left,
            paddingTop: insets.top,
          }}
        >
          {/* Fire's `Header`: 12 dp in from the list's edges, 4 dp above and below. */}
          <View style={{ paddingHorizontal: s(24), paddingVertical: s(8) }}>
            <Text
              style={{
                ...setupType("tagline", width),
                fontFamily: setFontFor("Jost", "400"),
                color: palette.text,
              }}
            >
              Channels
            </Text>
            {/* Under the title, outside the list, so they never land on a row (Fire's `Header` note lines, in its order: why
              nothing can be changed, the save warning, why the last edit was refused). */}
            {[
              readOnly,
              props.notice,
              screen.message,
              choosing ? "Choosing channels…" : null,
              gettingReady ? GETTING_READY : null,
            ].map((note, at) =>
              note ? (
                <Text
                  key={at}
                  accessibilityLiveRegion="polite"
                  style={{ ...noteType(width), color: palette.dim }}
                >
                  {note}
                </Text>
              ) : null,
            )}
          </View>
        </View>
        <FlashList
          ref={listRef}
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          extraData={[focus, screen.household]}
          getItemType={(item) => item.kind}
          // FlashList recycles a fixed pool of row views instead of creating and destroying them while scrolling. The
          // draw distance keeps that pool small: fast scrolling on a 1 GB stick ran the graphics driver out of buffers
          // when a long list kept over a hundred rows drawn (#124).
          drawDistance={s(ITEM_HEIGHT) * LIST_DRAW_ROWS}
          // Only `scrollToIndex` moves the list: left to the platform, Up and Down scrolled it behind an open sheet.
          scrollEnabled={false}
          showsVerticalScrollIndicator={false}
          style={styles.list}
          // Fire's `spacedBy(2.dp)`.
          ItemSeparatorComponent={gapOf(s(4))}
          contentContainerStyle={{ paddingLeft: insets.left }}
        />
        {/* Fire's `HeadsUp`, under the list so it never scrolls away. Fire shows it to whoever can switch channels on
            (Pro there); here that is every viewer until Pro is ported (#765). */}
        <Text
          style={{
            ...typeOf("secondary", s),
            color: palette.dim,
            paddingLeft: insets.left + s(24),
            paddingRight: s(24),
            paddingVertical: s(8),
          }}
        >
          {HEADS_UP}
        </Text>
      </View>
      {overlays}
    </View>
  );
}

/** The list's spacing: one component per height, so a render does not remount the separators. */
const gaps = new Map<number, () => React.JSX.Element>();
function gapOf(height: number): () => React.JSX.Element {
  let gap = gaps.get(height);
  if (gap === undefined) {
    gap = () => <View style={{ height }} />;
    gaps.set(height, gap);
  }
  return gap;
}

/** How many rows beyond the visible ones FlashList draws ahead, each way (#124). */
const LIST_DRAW_ROWS = 4;

const stylesFor = (c: GuideColors) => {
  const palette = paletteFor(c);
  return StyleSheet.create({
    fill: StyleSheet.absoluteFillObject,
    ground: { position: "absolute", backgroundColor: palette.scrim },
    list: { flex: 1 },
    line: { flexDirection: "row", alignItems: "center" },
    // The household row stacks the label over its hint, so the hint wraps instead of running off the right edge.
    column: { flexDirection: "column", alignItems: "stretch" },
    panel: { backgroundColor: palette.scrim },
  });
};
