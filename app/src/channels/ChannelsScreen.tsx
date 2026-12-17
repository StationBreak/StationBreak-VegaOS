// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BackHandler,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Text } from "../layout/Text";
import { guideFigures, guideText } from "../layout/typography";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import {
  channelsKey,
  choiceText,
  confirmText,
  groupTitle,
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
import { useGuideColors } from "../layout/GuideThemeContext";
import { pictureRect } from "../layout/pictureRect";
import { useSafeInsets } from "../layout/ScreenFitContext";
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
// drawn in the band left of the live picture (the guide's hole, top-right), with the remote's keys fed into it. Every decision lives in the model; this file only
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
  readonly onWatch: (channelId: string) => void;
  readonly onClose: () => void;
  /** A line under the title (Fire's note line: the could-not-be-saved warning), in the secondary text colour; none when null. */
  readonly notice?: string | null;
}

const DESIGN_WIDTH = 1920;
/** The ring of the focus: 3 dp on the Fire, 6 px at the design width (Fire `FocusStyle.OutlineWidth`). */
const RING = 6;
/** The stripe of a row's band: 3 dp wide, 4 dp in from the row's edge (Fire `STRIPE_WIDTH`, `STRIPE_INSET`). */
const STRIPE_WIDTH = 6;
const STRIPE_INSET = 8;
/** The gap between the list and the picture, and under the picture to the panel (Fire `PanelGap`, 16 dp). */
const PANEL_GAP = 32;
/** The height of one item of the list, before scaling: a group heading, a row, or the Reset channels row. */
const ITEM_HEIGHT = 88;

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
  | { readonly kind: "channel"; readonly key: string; readonly row: ChannelRow }
  | { readonly kind: "reset"; readonly key: string };

/** The list of `rows`: a heading before each group, every row, then Reset channels. */
function itemsOf(rows: readonly ChannelRow[]): ListItem[] {
  const items: ListItem[] = [];
  let group: string | null = null;
  for (const row of rows) {
    if (row.group !== group) {
      items.push({
        kind: "heading",
        key: `heading:${row.group}`,
        title: groupTitle(row.group),
      });
      group = row.group;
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
    height: s(ITEM_HEIGHT) - s(8),
    borderRadius: s(8),
    paddingHorizontal: s(24),
    backgroundColor: palette.row,
    borderWidth: s(RING),
    borderColor: focused ? palette.ring : palette.noRing,
  };
}

/** A group's heading, named as the model names the group. */
const HeadingLine = React.memo(function HeadingLine(props: {
  readonly title: string;
  readonly s: (px: number) => number;
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const { title, s } = props;
  return (
    <View
      style={{
        height: s(ITEM_HEIGHT),
        justifyContent: "flex-end",
        paddingBottom: s(8),
      }}
    >
      <Text
        numberOfLines={1}
        style={{ fontSize: s(30), ...guideText("700"), color: palette.dim }}
      >
        {title}
      </Text>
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
  const stripe = stripeBandOf(row.number);
  return (
    <View style={{ height: s(ITEM_HEIGHT), justifyContent: "center" }}>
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
          style={{
            width: s(140),
            fontSize: s(34),
            ...guideFigures("700"),
            color: palette.text,
          }}
        >
          {row.number === null ? "\u2014" : String(row.number)}
        </Text>
        {/* Fire's ChannelsList RowLine: the initials are markInitialsOf(row.name) per row, not the guide's unique-per-band
            assignInitials. The box is Fire's 40 by 22 dp row mark (the guide's tile is 50 by 28); 2x for density 2. */}
        <View style={{ marginRight: s(20) }}>
          <ChannelMark
            markKey={row.markKey}
            initials={markInitialsOf(row.name)}
            box={markBox}
            fontSize={s(24)}
            color={palette.text}
            tint={tint}
          />
        </View>
        <Text
          numberOfLines={1}
          style={{
            flexShrink: 1,
            fontSize: s(36),
            ...guideText("500"),
            color: palette.text,
          }}
        >
          {row.name}
        </Text>
        {status !== "" && (
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              marginLeft: s(24),
              fontSize: s(30),
              color: palette.dim,
            }}
          >
            {status}
          </Text>
        )}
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
}): React.JSX.Element {
  const palette = useChannelsPalette();
  const styles = useThemedStyles(stylesFor);
  const { screen, s } = props;
  const { width, height } = useWindowDimensions();
  const insets = useSafeInsets();
  // Below the picture, to the safe edges (Fire: the panel under the hole, as wide as the hole, no taller than the room left).
  const hole = pictureRect(width, insets);
  const top = hole.top + hole.height + s(PANEL_GAP);
  const picker = screen.picker;
  const showingPicker =
    screen.panel !== null && screen.panel.kind === "number" && picker !== null;
  const title = panelTitle(screen);
  return (
    <View
      style={[
        styles.panel,
        {
          left: hole.left,
          top,
          width: hole.width,
          maxHeight: Math.max(0, height - insets.bottom - top),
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
              borderColor: at === screen.choice ? palette.ring : palette.noRing,
              color: palette.text,
            }}
          >
            {label}
          </Text>
        ))
      )}
    </View>
  );
}

// --- the screen -------------------------------------------------------------------------------------------------------

export function ChannelsScreen(props: ChannelsScreenProps): React.JSX.Element {
  const palette = useChannelsPalette();
  const styles = useThemedStyles(stylesFor);
  const { ctx, onSave, onReset, onWatch, onClose } = props;
  const { width } = useWindowDimensions();
  const s = useMemo(() => scaleFor(width), [width]);
  // The title, the list and the message keep to the safe area of the viewer's screen fit.
  const insets = useSafeInsets();

  const [screen, setScreen] = useState<ChannelsScreenState>(() =>
    openChannels(ctx, props.choices),
  );
  // The handler always reads the screen of the last press, never one from a render it has not seen yet.
  const latest = useRef(screen);
  latest.current = screen;

  const press = useCallback(
    (key: ChannelKey) => {
      const out = channelsKey(latest.current, key, ctx);
      latest.current = out.screen;
      setScreen(out.screen);
      for (const effect of out.effects) {
        if (effect.kind === "save") onSave(effect.choices);
        else if (effect.kind === "reset") onReset();
        else if (effect.kind === "watch") onWatch(effect.channelId);
        else onClose();
      }
    },
    [ctx, onSave, onReset, onWatch, onClose],
  );

  // D-pad and Select from the remote. Only a press counts, not the release (eventKeyAction 1).
  useTVEventHandler((event) => {
    const key = channelKeyOf(event.eventType);
    if (key !== null && event.eventKeyAction !== 1) press(key);
  });
  // Back goes through the platform's back handler, which this consumes so the app does not exit under the screen.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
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
      if (item.kind === "reset") {
        return <ResetLine focused={focus === "reset"} s={s} />;
      }
      return (
        <ChannelLine row={item.row} focused={item.row.id === focus} s={s} />
      );
    },
    [focus, s],
  );

  const hole = pictureRect(width, insets);
  const column = {
    left: insets.left,
    top: insets.top,
    bottom: insets.bottom,
    // To the picture's hole, less the gap (Fire: the band left of `pictureHole`).
    width: Math.max(0, hole.left - insets.left - s(PANEL_GAP)),
  };

  return (
    <View style={styles.fill} accessible={false}>
      <View style={[styles.column, column]}>
        <View>
          <Text
            style={{
              fontSize: s(56),
              ...guideText("800"),
              color: palette.text,
            }}
          >
            Channels
          </Text>
          {/* Under the title, outside the list, so it never lands on a row (Fire's header note line: secondary text, polite live region). */}
          {props.notice != null && (
            <Text
              accessibilityLiveRegion="polite"
              style={{ fontSize: s(30), color: palette.dim }}
            >
              {props.notice}
            </Text>
          )}
        </View>
        <FlashList
          ref={listRef}
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          extraData={focus}
          getItemType={(item) => item.kind}
          // FlashList recycles a fixed pool of row views instead of creating and destroying them while scrolling. The
          // draw distance keeps that pool small: fast scrolling on a 1 GB stick ran the graphics driver out of buffers
          // when a long list kept over a hundred rows drawn (#124).
          drawDistance={s(ITEM_HEIGHT) * LIST_DRAW_ROWS}
          showsVerticalScrollIndicator={false}
          style={styles.list}
          contentContainerStyle={{
            paddingTop: s(24),
            paddingBottom: s(24),
          }}
        />
        {screen.message !== "" && (
          <Text
            numberOfLines={1}
            style={{ fontSize: s(30), color: palette.dim }}
          >
            {screen.message}
          </Text>
        )}
      </View>
      {(screen.panel !== null || screen.confirmingReset) && (
        <PanelView screen={screen} s={s} />
      )}
    </View>
  );
}

/** How many rows beyond the visible ones FlashList draws ahead, each way (#124). */
const LIST_DRAW_ROWS = 4;

const stylesFor = (c: GuideColors) => {
  const palette = paletteFor(c);
  return StyleSheet.create({
    // Clear, so the picture shows in its corner; the list's column and the panel carry the page colour.
    fill: StyleSheet.absoluteFillObject,
    column: { position: "absolute", backgroundColor: palette.scrim },
    list: { flex: 1 },
    line: { flexDirection: "row", alignItems: "center" },
    panel: { position: "absolute", backgroundColor: palette.panel },
  });
};
