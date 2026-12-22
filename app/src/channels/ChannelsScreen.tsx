// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { addBackListener, unlessOpening } from "../stan/openingGate";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  StyleSheet,
  useWindowDimensions,
  type ViewStyle,
  View,
} from "react-native";
import { Text } from "../layout/Text";
import { BandFlag } from "../layout/BandFlag";
import { guideFigures, guideText, setupType } from "../layout/typography";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import {
  channelsKey,
  choiceText,
  confirmText,
  bandFlagText,
  groupFlagText,
  HOUSEHOLD_FOCUS,
  numberBandOf,
  type NumberBand,
  openChannels,
  optInText,
  panelChoices,
  rangeText,
  resetText,
  rowStatus,
  stripeBandOf,
  swapText,
  type ChannelKey,
  type ChannelRow,
  type ChannelsContext,
  type ChannelsScreen as ChannelsScreenState,
} from "./channelsModel";
import { formatClock } from "../guide/guideDetails";
import { dpUnit } from "../layout/designScale";
import { useGuideColors } from "../layout/GuideThemeContext";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { pictureRect } from "../layout/pictureRect";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import {
  paletteFor,
  useChannelsPalette,
  type ChannelsPalette,
} from "./channelsPalette";
import { ChannelMark } from "../marks/ChannelMark";
import { markInitialsOf } from "../marks/markInitials";
import type { ViewerChoices } from "./viewerChoices";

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
  readonly onSave: (choices: ViewerChoices) => void;
  readonly onReset: () => void;
  /** The "Use my collections" switch was turned (Fire `HouseholdLine`). */
  readonly onHousehold: (on: boolean) => void;
  readonly onWatch: (channelId: string) => void;
  readonly onClose: () => void;
  /** A line under the title (Fire's note line: the could-not-be-saved warning), in the secondary text colour; none when null. */
  readonly notice?: string | null;
  /** The choices cannot be changed (Fire's read-only lineup): the not-editable line shows and nothing reshapes. */
  readonly readOnly?: boolean;
  /** A reset is running (Fire's `choosing`): its line shows and OK does nothing. */
  readonly choosing?: boolean;
  /** A row's actions were opened, which takes the last save warning down (Fire's `select`). */
  readonly onSelectRow?: () => void;
}

const DESIGN_WIDTH = 1920;
/** The ring of the focus: 3 dp on the Fire, 6 px at the design width (Fire `FocusStyle.OutlineWidth`). */
const RING = 6;
/** The stripe of a row's band: 3 dp wide, 4 dp in from the row's edge (Fire `STRIPE_WIDTH`, `STRIPE_INSET`). */
const STRIPE_WIDTH = 6;
const STRIPE_INSET = 8;
/** The height of one item of the list, before scaling: a group heading, a row, or the Reset channels row. */
const ITEM_HEIGHT = 88;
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
  | { readonly kind: "heading"; readonly key: string; readonly title: string }
  | {
      readonly kind: "band";
      readonly key: string;
      readonly band: NumberBand;
    }
  | { readonly kind: "channel"; readonly key: string; readonly row: ChannelRow }
  | { readonly kind: "reset"; readonly key: string }
  | { readonly kind: "household"; readonly key: string };

/** The list of `rows`: a flag before each group, a band flag where the band changes inside it (Fire `linesOf`), every row, then Reset channels. */
function itemsOf(rows: readonly ChannelRow[]): ListItem[] {
  const items: ListItem[] = [{ kind: "household", key: "household" }];
  let group: string | null = null;
  let band: NumberBand | null = null;
  for (const row of rows) {
    if (row.group !== group) {
      const count = rows.filter((r) => r.group === row.group).length;
      items.push({
        kind: "heading",
        key: `heading:${row.group}`,
        title: groupFlagText(row.group, count),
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
    return item.kind === "channel" && item.row.id === focus;
  });
  return at < 0 ? 0 : at;
}

// --- the copy of an open panel ----------------------------------------------------------------------------------------

/** The row with `id`, or null. */
function rowWith(screen: ChannelsScreenState, id: string): ChannelRow | null {
  return screen.rows[screen.rowIndex.get(id) ?? -1] ?? null;
}

/** The name of the row with `id`, or "". */
function nameOf(screen: ChannelsScreenState, id: string): string {
  return rowWith(screen, id)?.name ?? "";
}

/** The line over a panel's choices: the question the panel asks. The actions panel asks nothing. */
function panelTitle(screen: ChannelsScreenState): string {
  const panel = screen.panel;
  if (panel === null) return resetText();
  if (panel.kind === "confirmOptIn") return optInText(nameOf(screen, panel.id));
  if (panel.kind === "swap") return swapText(panel.number, panel.holderName);
  if (panel.kind === "number") return rangeText();
  return "";
}

/** The labels of a panel's choices, in order. The number panel has none: it draws its digits instead. */
function panelLabels(screen: ChannelsScreenState): readonly string[] {
  const panel = screen.panel;
  if (panel === null) return [confirmText(null), choiceText("cancel")];
  if (panel.kind === "actions") {
    return panelChoices(screen).map((name) => choiceText(name));
  }
  if (panel.kind === "number") return [];
  return [confirmText(panel), choiceText("cancel")];
}

// --- drawing the list -------------------------------------------------------------------------------------------------

/** A row's card: the ring of the focus is always laid out (transparent when not focused), so a move never shifts the row (Fire `panelFocus`). */
function cardStyle(
  palette: ChannelsPalette,
  s: (px: number) => number,
  focused: boolean,
) {
  return {
    minHeight: s(ITEM_HEIGHT) - s(8),
    borderRadius: s(8),
    paddingHorizontal: s(24),
    backgroundColor: palette.row,
    borderWidth: s(RING),
    borderColor: focused ? palette.ring : palette.noRing,
  };
}

/** A group's flag (Fire `HeadingLine`): a 1 dp rule, then the name in capitals and how many channels it holds, in the teletype. */
const HeadingLine = React.memo(function HeadingLine(props: {
  readonly title: string;
  readonly s: (px: number) => number;
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const { title, s } = props;
  return (
    <View
      accessibilityRole="header"
      style={{ paddingTop: s(24), paddingBottom: s(8) }}
    >
      <View style={{ height: 1, backgroundColor: palette.line }} />
      <Text
        numberOfLines={1}
        style={{
          marginTop: s(12),
          fontSize: s(24),
          fontFamily: "SpaceMono-Bold",
          letterSpacing: s(24) * 0.13,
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
        paddingTop: s(12),
        paddingBottom: s(4),
      }}
    >
      <BandFlag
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
  // Only the number, the mark and the name are dimmed for a row with a reason: the reason stays at full strength so it can be read
  // (Fire `DIMMED_ALPHA`).
  const dim = status !== "" ? { opacity: DIMMED_ALPHA } : null;
  const stripe = stripeBandOf(row.number);
  return (
    <View style={{ minHeight: s(ITEM_HEIGHT), justifyContent: "center" }}>
      <View style={[styles.line, cardStyle(palette, s, focused)]}>
        {stripe !== null && (
          // Inside the ring, which is drawn round the card: the inset is measured from the card's outer edge.
          <View
            style={{
              position: "absolute",
              left: s(STRIPE_INSET - RING),
              top: s(STRIPE_INSET - RING),
              bottom: s(STRIPE_INSET - RING),
              width: s(STRIPE_WIDTH),
              backgroundColor: palette.band[stripe],
            }}
          />
        )}
        <Text
          style={[
            dim,
            {
              width: s(140),
              fontSize: s(34),
              ...guideFigures("700"),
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
        <View style={{ flexShrink: 1, paddingVertical: s(8) }}>
          <Text
            numberOfLines={1}
            style={[
              dim,
              {
                fontSize: s(36),
                ...guideText("500"),
                color: palette.text,
              },
            ]}
          >
            {row.labels === "" ? row.name : `${row.name}  ${row.labels}`}
          </Text>
          {status !== "" && (
            <Text
              numberOfLines={2}
              style={{ fontSize: s(28), color: palette.dim }}
            >
              {status}
            </Text>
          )}
        </View>
      </View>
    </View>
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
  return (
    <View style={{ minHeight: s(ITEM_HEIGHT), justifyContent: "center" }}>
      <View style={[styles.column, cardStyle(palette, s, focused)]}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          {/* The label takes the room the state leaves, so the two never run together. */}
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              fontSize: s(36),
              ...guideText("500"),
              color: palette.text,
            }}
          >
            Use my collections
          </Text>
          <Text
            style={{
              marginLeft: s(24),
              fontSize: s(36),
              ...guideText("600"),
              color: palette.text,
            }}
          >
            {on ? "On" : "Off"}
          </Text>
        </View>
        {/* The hint wraps inside the card (Fire's own wraps): it is longer than the list is wide. */}
        <Text style={{ fontSize: s(28), color: palette.dim }}>
          {`Built-in channels can use collections you made. Changes start at ${formatClock(changesAtMs)} tomorrow.`}
        </Text>
      </View>
    </View>
  );
});

/** The Reset channels row that stands after the rows. */
const ResetLine = React.memo(function ResetLine(props: {
  readonly focused: boolean;
  readonly s: (px: number) => number;
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const styles = useThemedStyles(stylesFor);
  const { focused, s } = props;
  return (
    <View style={{ height: s(ITEM_HEIGHT), justifyContent: "center" }}>
      <View style={[styles.line, cardStyle(palette, s, focused)]}>
        <Text
          numberOfLines={1}
          style={{
            fontSize: s(36),
            ...guideText("500"),
            color: palette.text,
          }}
        >
          Reset channels
        </Text>
      </View>
    </View>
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
  const picker = screen.picker;
  const showingPicker =
    screen.panel !== null && screen.panel.kind === "number" && picker !== null;
  const title = panelTitle(screen);
  return (
    <View style={place}>
      <View
        style={[
          styles.panel,
          {
            padding: s(32),
            borderRadius: s(16),
            borderWidth: s(RING),
            borderColor: palette.ring,
          },
        ]}
      >
        {title !== "" && (
          <Text
            numberOfLines={2}
            style={{
              fontSize: s(40),
              ...guideText("700"),
              color: palette.text,
              marginBottom: s(16),
            }}
          >
            {title}
          </Text>
        )}
        {showingPicker && picker !== null ? (
          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              marginTop: s(24),
            }}
          >
            {picker.digits.map((digit, at) => (
              <Text
                key={at}
                style={{
                  fontSize: s(72),
                  ...guideText("800"),
                  marginHorizontal: s(12),
                  paddingHorizontal: s(28),
                  paddingVertical: s(4),
                  borderRadius: s(10),
                  backgroundColor: palette.row,
                  // A ring, not only a colour change, marks the focus (Vega accessibility guidance); always drawn so
                  // the digits never shift.
                  borderWidth: s(4),
                  borderColor: at === picker.at ? palette.ring : palette.noRing,
                  color: palette.text,
                }}
              >
                {String(digit)}
              </Text>
            ))}
          </View>
        ) : (
          panelLabels(screen).map((label, at) => (
            <Text
              key={`${at}:${label}`}
              numberOfLines={1}
              style={{
                fontSize: s(38),
                ...guideText("500"),
                marginTop: s(12),
                paddingHorizontal: s(24),
                paddingVertical: s(16),
                borderRadius: s(8),
                backgroundColor: palette.row,
                // As for the digits: a ring marks the focus, and is always drawn so the choices never shift.
                borderWidth: s(4),
                borderColor:
                  at === screen.choice ? palette.ring : palette.noRing,
                color: palette.text,
              }}
            >
              {label}
            </Text>
          ))
        )}
      </View>
    </View>
  );
}

// Fire's `NoteLine`: tv-material's bodyMedium, 14 sp on 20 with 0.2 sp tracking.
const noteType = (width: number) => {
  const s = scaleFor(width);
  return {
    fontSize: s(28),
    lineHeight: s(40),
    letterSpacing: 0.2 * dpUnit(width),
  };
};

// --- the screen -------------------------------------------------------------------------------------------------------

export function ChannelsScreen(props: ChannelsScreenProps): React.JSX.Element {
  const palette = useChannelsPalette();
  const styles = useThemedStyles(stylesFor);
  const { ctx, onSave, onReset, onHousehold, onWatch, onClose } = props;
  const { readOnly = false, choosing = false, onSelectRow } = props;
  const { width, height } = useWindowDimensions();
  const s = useMemo(() => scaleFor(width), [width]);
  // The title, its note lines and the list keep to the safe area of the viewer's screen fit.
  const insets = useSafeInsets();

  const [screen, setScreen] = useState<ChannelsScreenState>(() =>
    openChannels(ctx, props.choices, readOnly),
  );
  // The handler always reads the screen of the last press, never one from a render it has not seen yet.
  const latest = useRef(screen);
  latest.current = screen;

  const press = useCallback(
    (key: ChannelKey) => {
      if (choosing && key === "OK") return;
      const out = channelsKey(latest.current, key, ctx);
      if (latest.current.panel === null && out.screen.panel?.kind === "actions")
        onSelectRow?.();
      latest.current = out.screen;
      setScreen(out.screen);
      for (const effect of out.effects) {
        if (effect.kind === "save") onSave(effect.choices);
        else if (effect.kind === "reset") onReset();
        else if (effect.kind === "household") onHousehold(effect.on);
        else if (effect.kind === "watch") onWatch(effect.channelId);
        else onClose();
      }
    },
    [
      ctx,
      choosing,
      onSave,
      onReset,
      onHousehold,
      onWatch,
      onClose,
      onSelectRow,
    ],
  );

  // D-pad and Select from the remote. Only a press counts, not the release (eventKeyAction 1).
  useTVEventHandler(
    unlessOpening((event) => {
      const key = channelKeyOf(event.eventType);
      if (key !== null && event.eventKeyAction !== 1) press(key);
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

  const items = useMemo(() => itemsOf(screen.rows), [screen.rows]);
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
        return <HeadingLine title={item.title} s={s} />;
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
        return <ResetLine focused={focus === "reset"} s={s} />;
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
  const gap = s(32);
  const listWidth = Math.max(0, hole.left - gap);
  const underTop = hole.top + hole.height;
  const panelPlace: ViewStyle = {
    position: "absolute",
    left: hole.left,
    top: underTop + s(16),
    right: insets.right,
    maxHeight: Math.max(0, height - underTop - s(16) - insets.bottom),
  };

  return (
    <View style={styles.fill} accessible={false} pointerEvents="box-none">
      {/* The page colour round the hole: the strips above, right of and under the picture. */}
      <View
        style={[
          styles.ground,
          { left: hole.left, top: 0, right: 0, height: hole.top },
        ]}
      />
      <View
        style={[
          styles.ground,
          {
            left: hole.left + hole.width,
            top: hole.top,
            right: 0,
            height: hole.height,
          },
        ]}
      />
      <View
        style={[
          styles.ground,
          { left: hole.left, top: underTop, right: 0, bottom: 0 },
        ]}
      />
      <View
        style={[
          styles.ground,
          { left: 0, top: 0, width: listWidth, bottom: 0 },
        ]}
      >
        <View
          style={{
            paddingLeft: insets.left,
            paddingRight: s(12),
            paddingTop: insets.top,
          }}
        >
          <Text
            style={{
              ...setupType("tagline", width),
              ...guideText("400"),
              color: palette.text,
            }}
          >
            Channels
          </Text>
          {/* Under the title, outside the list, so they never land on a row (Fire's `Header` note lines, in its order: not
              editable, the save warning, why the last edit was refused, choosing). */}
          {[
            readOnly
              ? "Channels can't be changed on this TV until the app is updated."
              : null,
            props.notice,
            screen.message,
            choosing ? "Choosing channels\u2026" : null,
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
          showsVerticalScrollIndicator={false}
          style={styles.list}
          contentContainerStyle={{
            paddingLeft: insets.left,
            paddingRight: s(12),
            paddingTop: s(24),
            paddingBottom: Math.max(s(24), insets.bottom),
          }}
        />
      </View>
      {(screen.panel !== null || screen.confirmingReset) && (
        <PanelView screen={screen} s={s} place={panelPlace} />
      )}
    </View>
  );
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
    // The household card stacks the label row over its hint, so the hint wraps inside the card instead of running off its right edge.
    column: { flexDirection: "column", alignItems: "stretch" },
    panel: { backgroundColor: palette.panel },
  });
};
