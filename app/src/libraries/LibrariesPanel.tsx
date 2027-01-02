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
import { SpokenFocus } from "../layout/SpokenFocus";
import { Text } from "../layout/Text";
import { dpFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { backHint, okHint } from "../layout/keyHints";
import { useSafeInsets } from "../layout/ScreenFitContext";
import type { GuideTheme } from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";
import { setRole } from "../layout/setType";
import { SetKeyHintRow } from "../set/SetKeyHints";
import { SetPanel, SetSheetHeader, setPanelStyle } from "../set/SetPanel";
import { setRowText, SetRowBox } from "../set/SetRow";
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

// Settings, Libraries (Fire `LibrariesSettingsScreen`, `LibrariesDestination`): The set's settings panel over live TV, with the picture's
// hole kept clear. The header, "Signed in to <server>", one line for what is happening or why nothing can be changed, a row per library
// and the key hints. Keys are model-driven, as in the guide: Up and Down move, Select ticks or unticks at once, Back closes once, Left and
// Right do nothing. The rest of the screen is transparent: the live screen under it paints the page round the picture. Names and ticks only.

export interface LibrariesPanelProps {
  readonly choices: LibraryChoices;
  /** The stored choice the visit opens over (null: none to show). Read once, when the panel opens. */
  readonly stored: ReadonlySet<string> | null;
  /** The signed-in server's name; none when it has none. */
  readonly serverName: string | null;
  /** Back: the panel is done (called once). */
  readonly onDone: () => void;
}

/** Fire's dp between rows (`SheetMeasures.RowGap`). */
const ROW_GAP = 4;
const HINTS = [okHint("Change"), backHint("Library")];

export function LibrariesPanel(props: LibrariesPanelProps): React.JSX.Element {
  const { choices, serverName, onDone } = props;
  const { theme } = useGuideTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeInsets();
  const dp = useMemo(() => dpFor(width), [width]);
  const styles = useMemo(() => stylesFor(width, theme), [width, theme]);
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

  // The panel's room, for the debug trace.
  const panelStyle = setPanelStyle(width, insets, SET_COLORS[theme]);
  const panel = {
    width: panelStyle.width - insets.left - panelStyle.paddingRight,
    height: height - insets.top - insets.bottom,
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
    const gap = state.focus < state.rows.length - 1 ? dp(ROW_GAP) : 0;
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
  }, [state.focus, state.rows.length, dp]);
  useEffect(keepFocus, [keepFocus]);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* The screen reader's one voice for the focus: the focused row's words and its tick, as a polite live region (Fire `announcingFocus`). */}
      {focused !== undefined && (
        <SpokenFocus words={spokenOf(focused)} value={tickText(focused)} />
      )}
      <SetPanel>
        <SetSheetHeader
          title={LIBRARIES_PANEL_TEXT.title}
          breadcrumb="Library"
        />
        <View style={styles.header}>
          {serverName !== null && (
            <Text style={styles.note}>
              {LIBRARIES_PANEL_TEXT.signedIn(serverName)}
            </Text>
          )}
          {state.phase === "Loading" && (
            <Note styles={styles}>{LIBRARIES_PANEL_TEXT.loading}</Note>
          )}
          {state.phase === "Unavailable" && (
            <Note styles={styles}>{LIBRARIES_PANEL_TEXT.unavailable}</Note>
          )}
          {state.notice !== null && (
            <Note styles={styles}>{noticeText(state.notice)}</Note>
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
              width={width}
              styles={styles}
            />
          )}
          ItemSeparatorComponent={RowGap}
          showsVerticalScrollIndicator={false}
          style={styles.list}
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
        <View style={styles.hints}>
          <SetKeyHintRow pairs={HINTS} />
        </View>
      </SetPanel>
    </View>
  );
}

const RowGap = () => {
  const { width } = useWindowDimensions();
  return <View style={{ height: dpFor(width)(ROW_GAP) }} />;
};

// A line under the title: polite, so a screen reader says it when it changes (Fire `NoteLine`).
const Note = ({
  styles,
  children,
}: {
  readonly styles: ReturnType<typeof stylesFor>;
  readonly children: string;
}) => (
  <Text aria-live="polite" style={styles.note}>
    {children}
  </Text>
);

const Line = React.memo(function Line(props: {
  readonly row: LibraryRow;
  readonly focused: boolean;
  readonly width: number;
  readonly styles: ReturnType<typeof stylesFor>;
}) {
  const { row, focused, width, styles } = props;
  const status = rowStatusText(row);
  return (
    <SetRowBox
      focused={focused}
      accessible
      role="checkbox"
      aria-label={spokenOf(row)}
      aria-checked={row.ticked}
      aria-selected={focused}
      accessibilityHint="Selects or clears this library"
      accessibilityValue={{ text: tickText(row) }}
      style={styles.line}
    >
      <TickBox ticked={row.ticked} dp={dpFor(width)} panel />
      <View style={styles.texts}>
        <Text style={[styles.name, setRowText(width, focused)]}>
          {rowName(row)}
        </Text>
        {status !== null && <Text style={styles.status}>{status}</Text>}
      </View>
    </SetRowBox>
  );
});

function stylesFor(width: number, theme: GuideTheme) {
  const dp = dpFor(width);
  const colors = SET_COLORS[theme];
  return StyleSheet.create({
    header: { paddingHorizontal: dp(10), paddingVertical: dp(ROW_GAP) },
    note: { ...setRole("sentence", width), color: colors.textSecondary },
    status: { ...setRole("subLine", width), color: colors.textSecondary },
    name: { color: colors.textPrimary },
    texts: { flexShrink: 1, marginLeft: dp(10) },
    list: { flex: 1 },
    // Fire `LibraryLine`: a set row 36 dp high and 10 by 6 dp inside.
    line: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: dp(36),
      paddingHorizontal: dp(10),
      paddingVertical: dp(6),
    },
    hints: { paddingLeft: dp(10), paddingTop: dp(ROW_GAP) },
  });
}
