// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useOkRepeat } from "../guide/okRepeat";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { addBackListener, unlessOpening } from "../stan/openingGate";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { traceFields } from "../debugTrace";
import { Text } from "../layout/Text";
import { guideProse, guideText, setupType } from "../layout/typography";
import { dpFor, dpUnit, scaleFor } from "../layout/designScale";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { pictureRect } from "../layout/pictureRect";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import type { LibraryChoices } from "./libraryChoices";
import {
  LIBRARIES_PANEL_TEXT,
  noticeText,
  rowName,
  rowStatusText,
  spokenOf,
  tickText,
  type LibraryRow,
} from "./libraryRows";
import { TickBox } from "./TickBox";

// Settings, Libraries (Fire `LibrariesSettingsScreen`, `LibrariesDestination`): a left panel over live TV, inside the safe area, with the
// picture's hole kept clear. The title, "Signed in to <server>", one line for what is happening or why nothing can be changed, and a
// row per library. Keys are model-driven, as in the guide: Up and Down move, Select ticks or unticks at once, Back closes once, Left and
// Right do nothing. The panel is transparent: the live screen under it paints the page round the picture. Names and ticks only.

export interface LibrariesPanelProps {
  readonly choices: LibraryChoices;
  /** The stored choice the visit opens over (null: none to show). Read once, when the panel opens. */
  readonly stored: ReadonlySet<string> | null;
  /** The signed-in server's name; none when it has none. */
  readonly serverName: string | null;
  /** Back: the panel is done (called once). */
  readonly onDone: () => void;
}

/** The gap between the panel and the picture's hole, before scaling (Fire `PanelGap`). */
const PANEL_GAP = 32;
/** Fire `drawnFocus` grows the focused row. */
const FOCUS_SCALE = 1.02;

export function LibrariesPanel(props: LibrariesPanelProps): React.JSX.Element {
  const { choices, serverName, onDone } = props;
  const styles = useThemedStyles(stylesFor);
  const { width, height } = useWindowDimensions();
  const s = useMemo(() => scaleFor(width), [width]);
  const insets = useSafeInsets();
  const dp = useMemo(() => dpFor(width), [width]);
  // Fire's sp, unrounded: tracking is under a pixel.
  const sp = dpUnit(width);
  const opening = useRef(props.stored);
  const state = useSyncExternalStore(choices.subscribe, choices.getState);

  // A clean visit each time the panel shows; what is pressed and still out belongs to `choices`, not to the visit.
  useEffect(() => {
    choices.open(opening.current);
    return () => choices.close();
  }, [choices]);

  // D-pad and Select from the remote. Only a press counts, not the release (eventKeyAction 1), and a held OK only once
  // (the press that opened the panel may still be down). Left and Right are not read.
  const okRepeat = useOkRepeat(true);
  useTVEventHandler(
    unlessOpening((event) => {
      const released = event.eventKeyAction === 1;
      if (okRepeat(event.eventType === "select", released) || released) return;
      if (event.eventType === "up") choices.move(true);
      else if (event.eventType === "down") choices.move(false);
      else if (event.eventType === "select") choices.select();
    }),
  );
  // Back goes through the platform's back handler, which this consumes so the app does not exit under the panel; it closes once.
  const finished = useRef(false);
  useEffect(() => {
    const sub = addBackListener(() => {
      if (!finished.current) {
        finished.current = true;
        onDone();
      }
      return true;
    });
    return () => sub.remove();
  }, [onDone]);

  const hole = pictureRect(width, insets);
  const panel = {
    left: insets.left,
    top: insets.top,
    width: Math.max(0, hole.left - insets.left - s(PANEL_GAP)),
    height: Math.max(0, height - insets.top - insets.bottom),
  };

  const list = useRef<FlashListRef<LibraryRow>>(null);
  const viewport = useRef(0);
  const focused = state.rows[state.focus];
  useEffect(() => {
    traceFields("libraries:state", {
      loading: state.phase === "Loading" ? 1 : 0,
      unavailable: state.phase === "Unavailable" ? 1 : 0,
      rows: state.rows.length,
      focus: state.focus,
      panelw: Math.round(panel.width),
      panelh: Math.round(panel.height),
    });
  }, [state.phase, state.rows.length, state.focus, panel.width, panel.height]);
  // Fire `keepVisible`: scroll only when the focused row is not wholly in view, and only until it is. Also run on a size change: a
  // row's "Saving…" line or a header note can push it out without a move.
  const keepFocus = useCallback(() => {
    const at = list.current;
    const row = at?.getLayout(state.focus);
    if (!at || !row || viewport.current === 0) return;
    const top = row.y + at.getFirstItemOffset();
    // A cell but the last holds the gap under its row.
    const gap = state.focus < state.rows.length - 1 ? s(4) : 0;
    const bottom = top + row.height - gap;
    const offset = at.getAbsoluteLastScrollOffset();
    if (top < offset) {
      at.scrollToOffset({ offset: top, animated: false });
    } else if (bottom > offset + viewport.current) {
      at.scrollToOffset({
        offset: bottom - viewport.current,
        animated: false,
      });
    }
  }, [state.focus, state.rows.length, s]);
  useEffect(keepFocus, [keepFocus]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* The screen reader's one voice for the focus: the focused row's words and its tick, as a polite live region (Fire `announcingFocus`). */}
      {focused !== undefined && (
        <View
          accessible
          aria-live="polite"
          aria-label={spokenOf(focused)}
          accessibilityValue={{ text: tickText(focused) }}
          style={styles.voice}
        />
      )}
      <View style={[styles.panel, panel]}>
        <View style={{ paddingHorizontal: s(24), paddingVertical: s(8) }}>
          <Text style={[styles.title, setupType("tagline", width)]}>
            {LIBRARIES_PANEL_TEXT.title}
          </Text>
          {serverName !== null && (
            // Fire's `SignedInLine` is the sheet's caption: 14 sp, 1.2x line.
            <Text style={[styles.note, guideProse(s(28))]}>
              {LIBRARIES_PANEL_TEXT.signedIn(serverName)}
            </Text>
          )}
          {state.phase === "Loading" && (
            <Note s={s} sp={sp}>
              {LIBRARIES_PANEL_TEXT.loading}
            </Note>
          )}
          {state.phase === "Unavailable" && (
            <Note s={s} sp={sp}>
              {LIBRARIES_PANEL_TEXT.unavailable}
            </Note>
          )}
          {state.notice !== null && (
            <Note s={s} sp={sp}>
              {noticeText(state.notice)}
            </Note>
          )}
        </View>
        {/* The list the Channels screen draws on: the stick's own, which shows its rows (a plain FlatList drew none here). */}
        <FlashList
          ref={list}
          data={state.rows}
          keyExtractor={(row) => row.id}
          extraData={state.focus}
          renderItem={({ item, index }) => (
            <Line
              row={item}
              focused={index === state.focus}
              dp={dp}
              s={s}
              sp={sp}
            />
          )}
          ItemSeparatorComponent={RowGap}
          showsVerticalScrollIndicator={false}
          // The list clips: room at its sides for the focused row's growth, taken back so the rows keep the panel's width.
          style={[styles.list, { marginHorizontal: -s(12) }]}
          contentContainerStyle={{ paddingHorizontal: s(12) }}
          onContentSizeChange={keepFocus}
          onLayout={(e) => {
            viewport.current = e.nativeEvent.layout.height;
            keepFocus();
            traceFields("libraries:list", {
              listw: Math.round(e.nativeEvent.layout.width),
              listh: Math.round(e.nativeEvent.layout.height),
            });
          }}
        />
      </View>
    </View>
  );
}

// Fire's 2 dp between rows.
const RowGap = () => {
  const { width } = useWindowDimensions();
  return <View style={{ height: scaleFor(width)(4) }} />;
};

// A line under the title: polite, so a screen reader says it when it changes (Fire `NoteLine`).
const Note = ({
  s,
  sp,
  children,
}: {
  readonly s: (px: number) => number;
  readonly sp: number;
  readonly children: string;
}) => {
  const styles = useThemedStyles(stylesFor);
  return (
    <Text
      aria-live="polite"
      style={[
        styles.note,
        { fontSize: s(32), lineHeight: s(40), letterSpacing: 0.2 * sp },
      ]}
    >
      {children}
    </Text>
  );
};

const Line = React.memo(function Line(props: {
  readonly row: LibraryRow;
  readonly focused: boolean;
  readonly dp: (n: number) => number;
  readonly s: (px: number) => number;
  readonly sp: number;
}) {
  const { row, focused, dp, s, sp } = props;
  const styles = useThemedStyles(stylesFor);
  const status = rowStatusText(row);
  return (
    <View
      accessible
      role="checkbox"
      aria-label={spokenOf(row)}
      aria-checked={row.ticked}
      aria-selected={focused}
      accessibilityHint="Selects or clears this library"
      accessibilityValue={{ text: tickText(row) }}
      // React Native's border takes room, Compose's ring does not: the padding is Fire's 12 and 6 dp less the 3 dp ring.
      style={[
        styles.line,
        {
          paddingHorizontal: s(24) - s(6),
          paddingVertical: s(12) - s(6),
          borderWidth: s(6),
          borderRadius: s(8),
        },
        focused && styles.focused,
      ]}
    >
      <TickBox ticked={row.ticked} dp={dp} panel />
      <View style={[styles.texts, { marginLeft: s(24) }]}>
        <Text
          style={[
            styles.name,
            { fontSize: s(32), lineHeight: s(48), letterSpacing: 0.5 * sp },
          ]}
        >
          {rowName(row)}
        </Text>
        {status !== null && (
          <Text
            style={[
              styles.note,
              { fontSize: s(32), lineHeight: s(40), letterSpacing: 0.2 * sp },
            ]}
          >
            {status}
          </Text>
        )}
      </View>
    </View>
  );
});

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    // Fire's `LocalPanelColors.ground` is the guide's page.
    panel: { position: "absolute", backgroundColor: c.page },
    voice: { position: "absolute", width: 1, height: 1, opacity: 0 },
    title: { color: c.textPrimary, ...guideText("400") },
    note: { color: c.textSecondary },
    name: { color: c.textPrimary },
    texts: { flexShrink: 1 },
    list: { flex: 1 },
    // The ring is always laid out (transparent when not focused), so a move never shifts the row.
    line: {
      flexDirection: "row",
      alignItems: "center",
      borderColor: "transparent",
    },
    focused: {
      borderColor: c.focusFill,
      transform: [{ scale: FOCUS_SCALE }],
    },
  });
