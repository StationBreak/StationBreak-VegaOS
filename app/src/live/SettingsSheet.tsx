import React, { useEffect, useMemo, useRef, useState } from "react";
import { addBackListener } from "../stan/openingGate";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { Text } from "../layout/Text";
import { traceFields } from "../debugTrace";
import { dpFor, scaleFor } from "../layout/designScale";
import { EdgeFade, FADE_OPACITIES } from "../layout/EdgeFade";
import { SetKeyCap, SetKeyHintRow } from "../set/SetKeyHints";
import { setRowText, SetRowBox, SetValueDots } from "../set/SetRow";
import { SetPanel, SetPanelGround, SetSheetHeader } from "../set/SetPanel";
import { SET_COLORS, type SetColors } from "../layout/setTheme";
import { setFontFor, setRole } from "../layout/setType";
import { useChannelChange } from "../layout/ChannelChangeContext";
import {
  CHANNEL_CHANGE_LABELS,
  nextChannelChange,
  type ChannelChangeStyle,
} from "../layout/channelChange";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { useScreenFit, useSafeInsets } from "../layout/ScreenFitContext";
import {
  GUIDE_THEME_LABELS,
  nextTheme,
  type GuideTheme,
} from "../layout/guideTheme";
import {
  SCREEN_FIT_LABELS,
  nextFit,
  type Insets,
  type ScreenFit,
} from "../layout/screenFit";
import {
  LOCKED_NOTE,
  SETTINGS_KINDS,
  SETTINGS_LABELS,
  capOptions,
  choiceArrow,
  familyArrow,
  familySelect,
  familyValue,
  FADE_STRIP,
  edgeFadesFor,
  noteClearOffset,
  groupsFor,
  helpOf,
  hintsOf,
  isInert,
  openSheet,
  pressSheet,
  rowsHeightFor,
  rowsOf,
  windowOffsetFor,
  spokenHelp,
  type FamilyIntent,
  type FamilyView,
  type SettingsRow,
  type SheetKey,
  type SheetState,
} from "./settingsSheet";
import { QR_INK, QR_PATH, QR_SIDE, QR_TILE } from "./userGuideQr";
import { backHint } from "../layout/keyHints";

// Each choice's values in the order Left and Right step through them (Fire `THEMES`, `FITS`, `CHANGES`).
const THEMES: readonly GuideTheme[] = ["dark", "light"];
const FITS: readonly ScreenFit[] = ["safe", "edge"];
const CHANGES: readonly ChannelChangeStyle[] = ["stan", "snow"];
// How many dots a choice row shows, one for each of its values (Fire `ChoiceShown.count`).
const PIP_COUNTS: Partial<Record<SettingsRow, number>> = {
  appearance: THEMES.length,
  screenFit: FITS.length,
  channelChange: CHANGES.length,
};

// The guide's Settings sheet, drawn over the guide (Fire: GuideSettingsSheet.kt at 94c4c413). Its rows come from `settingsSheet.ts`; it
// holds the keys while it is the top of the stack, and leaves them (and Back) to what is over it (`covered`: the sign-out question). The
// remote's keys reach it through `keys`, which the live screen (the one place that listens to the remote) calls with each press.

const KEYS: Readonly<Record<string, SheetKey | "left" | "right">> = {
  up: "up",
  down: "down",
  select: "select",
  left: "left",
  right: "right",
};

export interface SettingsSheetProps {
  /** Back: close the sheet. */
  readonly onClose: () => void;
  /** Select on a row. The sheet stays open under what the row opens. */
  readonly onRow: (row: SettingsRow) => void;
  /** The live screen's door for the remote's presses: the sheet sets it while it is up, and clears it when it goes. */
  readonly keys: React.MutableRefObject<((eventType: string) => void) | null>;
  /** Something is over the sheet (the sign-out question): it takes no key and leaves Back to that. */
  readonly covered?: boolean;
  /** There is a server whose libraries can be changed: the Library group's Libraries link is there. */
  readonly libraries: boolean;
  /** The line under Update library: updating, when it updated, or why it did not. */
  readonly updateLine?: string | null;
  /**
   * Family Mode (Fire: Kids Mode, renamed): what its rows show, and what a key on them asks (`onFamily`: the PIN pad, turning it on, a
   * cap). Absent: the app has no lock, and the sheet has no Family Mode group.
   *
   * REQUIREMENTS for the app that passes it: (1) once it has a lock it must pass a view for the sheet's whole life, `{ known: false, ... }`
   * while the stored lock loads or is read again, NEVER `undefined`: absent means no lock, and Libraries, Update library and Sign out are live
   * then. (2) A cap asked with the mode off arrives as `{ kind: "cap" }` with no PIN (Fire's design, `kidsChanged`), so the handler must read
   * the lock as it is when it answers and ask for the PIN (`capWithPin`) if the mode has turned on since the key.
   */
  readonly family?: FamilyView;
  readonly onFamily?: (intent: FamilyIntent) => void;
}

export function SettingsSheet({
  onClose,
  onRow,
  keys,
  covered,
  libraries,
  updateLine,
  family,
  onFamily,
}: SettingsSheetProps) {
  const groups = useMemo(
    () => groupsFor({ libraries, family }),
    [libraries, family],
  );
  const familyNow = useRef(family);
  familyNow.current = family;
  const askFamily = useRef(onFamily);
  askFamily.current = onFamily;
  const rows = useMemo(() => rowsOf(groups), [groups]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  // The sheet's inner, title and foot heights as laid out: the rows get exactly what is left (`rowsHeightFor`), however tall the well grows.
  const [measured, setMeasured] = useState<{
    inner: number | null;
    title: number | null;
    foot: number | null;
  }>({ inner: null, title: null, foot: null });
  const measure = (part: "inner" | "title" | "foot", h: number) =>
    setMeasured((m) => (m[part] === h ? m : { ...m, [part]: h }));
  const rowsHeight = rowsHeightFor(
    measured.inner,
    measured.title,
    measured.foot,
  );
  // The rows are a clipped window over a content View the sheet moves itself (`offset`, from its own state): the platform never scrolls them, so
  // what it does with D-pad keys cannot move the focused row out of the window. `contentHeight` is the content's laid-out height.
  const [offset, setOffset] = useState(0);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  // Which edges of the window have more beyond them, from the sheet's own state: the edge fades (Fire `scrollEdgeFade`).
  const fades =
    rowsHeight === null || contentHeight === null
      ? { top: false, bottom: false }
      : edgeFadesFor(offset, rowsHeight, contentHeight);
  // Each group's and row's place in the content, from layout: where the focused row is when the window follows it.
  const places = useRef(new Map<string, { y: number; h: number }>());
  const placeNote = (id: SettingsRow, at: { y: number; height: number }) =>
    places.current.set(`n:${id}`, { y: at.y, h: at.height });
  const state = useRef<SheetState>(openSheet(rows));
  const [row, setRow] = useState(state.current.row);
  const { width } = useWindowDimensions();
  const insets = useSafeInsets();
  const { fit, setFit } = useScreenFit();
  const fitNow = useRef({ fit, setFit });
  fitNow.current = { fit, setFit };
  const { style: change, setStyle: setChange } = useChannelChange();
  const changeNow = useRef({ change, setChange });
  changeNow.current = { change, setChange };
  const { theme, setTheme } = useGuideTheme();
  const themeNow = useRef({ theme, setTheme });
  themeNow.current = { theme, setTheme };
  // The value each choice row shows.
  const choiceValues: Partial<Record<SettingsRow, string>> = {
    appearance: GUIDE_THEME_LABELS[theme],
    screenFit: SCREEN_FIT_LABELS[fit],
    channelChange: CHANNEL_CHANGE_LABELS[change],
  };
  const pipAt = (r: SettingsRow): number =>
    r === "appearance"
      ? THEMES.indexOf(theme)
      : r === "screenFit"
        ? FITS.indexOf(fit)
        : CHANGES.indexOf(change);
  const set = SET_COLORS[theme];
  const styles = useMemo(
    () => stylesFor(width, insets, set),
    [width, insets, set],
  );
  const close = useRef(onClose);
  close.current = onClose;
  const choose = useRef(onRow);
  choose.current = onRow;
  const isCovered = useRef(covered === true);
  isCovered.current = covered === true;

  // The user guide's QR code, in the sheet's place (Fire `GuideUserGuide`): OK and Back return to the sheet, on its row; every
  // other key is kept and does nothing.
  const [guideShown, setGuideShown] = useState(false);
  const guideRef = useRef(false);
  const showGuide = (shown: boolean) => {
    guideRef.current = shown;
    setGuideShown(shown);
  };

  const press = (key: SheetKey | "left" | "right") => {
    if (isCovered.current) return;
    if (guideRef.current) {
      if (key === "select" || key === "back") showGuide(false);
      return;
    }
    // The focused row has left the sheet (Change PIN goes when Family Mode turns on): a key does nothing until the focus is back on a row.
    if (!rowsRef.current.includes(state.current.row)) return;
    const fam = familyNow.current;
    // Left and Right step a choice's value back and on, stopping at the ends (Fire `stepped`), or move Family Mode's rows; nowhere else.
    if (key === "left" || key === "right") {
      const at = state.current.row;
      if (at === "appearance") {
        const to = choiceArrow(THEMES, themeNow.current.theme, key);
        if (to !== null) themeNow.current.setTheme(to);
      } else if (at === "screenFit") {
        const to = choiceArrow(FITS, fitNow.current.fit, key);
        if (to !== null) fitNow.current.setFit(to);
      } else if (at === "channelChange") {
        const to = choiceArrow(CHANGES, changeNow.current.change, key);
        if (to !== null) changeNow.current.setChange(to);
      } else if (fam !== undefined) {
        const intent = familyArrow(at, key, fam);
        if (intent !== null) askFamily.current?.(intent);
      }
      return;
    }
    // Family Mode switches the rows that could sidestep it off: Select does nothing on them (Fire `isInert`).
    if (key === "select" && isInert(state.current.row, fam)) return;
    // A Family Mode row's Select is the app's to answer, never `onRow`'s, even when the view has gone (it asks nothing then).
    if (
      key === "select" &&
      (state.current.row === "familyMode" ||
        state.current.row === "familyCap" ||
        state.current.row === "changePin")
    ) {
      const intent =
        fam === undefined ? null : familySelect(state.current.row, fam);
      if (intent !== null) askFamily.current?.(intent);
      return;
    }
    const result = pressSheet(state.current, key, rowsRef.current);
    state.current = result.state;
    setRow(result.state.row);
    if (result.effect === "close") close.current();
    else if (result.effect !== null) {
      // Appearance, Screen fit and the channel-change style cycle their own value (rows of the sheet's own); every other row is the screen's to do.
      if (result.effect === "screenFit") {
        const now = fitNow.current;
        now.setFit(nextFit(now.fit));
      } else if (result.effect === "channelChange") {
        const now = changeNow.current;
        now.setChange(nextChannelChange(now.change));
      } else if (result.effect === "appearance") {
        const now = themeNow.current;
        now.setTheme(nextTheme(now.theme));
      } else if (result.effect === "userGuide") {
        showGuide(true);
      } else choose.current(result.effect);
    }
  };

  // The rows changed under the focus (Change PIN goes when Family Mode turns on): the focus moves to the Cap row, or the first row.
  useEffect(() => {
    if (rows.includes(state.current.row)) return;
    const to = rows.includes("familyCap") ? "familyCap" : rows[0];
    state.current = { row: to };
    setRow(to);
  }, [rows]);

  // The window follows the focus: the focused row, with its group's flag when it is the group's first, is kept inside it. Runs again when the window
  // or the content changes size (a well that grows shortens the window), so the row is never left under the foot.
  useEffect(() => {
    const group = groups.find((g) => g.rows.includes(row));
    if (group === undefined || rowsHeight === null || contentHeight === null) {
      return;
    }
    const g = places.current.get(`g:${group.flag}`);
    const r = places.current.get(`r:${row}`);
    if (g === undefined || r === undefined) return;
    // A row's place is within its group's. The group's first row takes the flag above it too.
    const first = group.rows[0] === row;
    const top = first ? g.y : g.y + r.y;
    // The fade's strips, as tall as they are drawn.
    const fade = FADE_OPACITIES.length * scaleFor(width)(FADE_STRIP);
    const notes = groups.flatMap((other) =>
      other.rows.flatMap((id) => {
        if (!isInert(id, family) && !(id === "update" && updateLine != null)) {
          return [];
        }
        const flag = places.current.get(`g:${other.flag}`);
        const at = places.current.get(`r:${id}`);
        const note = places.current.get(`n:${id}`);
        if (!flag || !at || !note) return [];
        const y = flag.y + at.y + note.y;
        return [{ top: y, bottom: y + note.h }];
      }),
    );
    setOffset((now) => {
      const to = windowOffsetFor(
        now,
        rowsHeight,
        contentHeight,
        top,
        first ? r.y + r.h : r.h,
      );
      return noteClearOffset(
        to,
        rowsHeight,
        contentHeight,
        Math.max(to, top - fade),
        fade,
        notes,
      );
    });
  }, [row, groups, rowsHeight, contentHeight, width, family, updateLine]);

  // Debug builds only (a release build prints nothing): where everything is at each focus, so a stick run can show why a row is not on screen.
  // inner, title, foot and rows are the measured heights (-1 unmeasured), off and view the window's offset and height, ch the content height, gy and ry
  // the focused group's and row's place in the content, rh its height.
  useEffect(() => {
    const group = groups.find((g) => g.rows.includes(row));
    const g = group && places.current.get(`g:${group.flag}`);
    const r = places.current.get(`r:${row}`);
    const n = (v: number | null | undefined) =>
      v === null || v === undefined || !Number.isFinite(v) ? -1 : Math.round(v);
    traceFields("settings:lay", {
      row: rows.indexOf(row),
      inner: n(measured.inner),
      title: n(measured.title),
      foot: n(measured.foot),
      rows: n(rowsHeight),
      off: n(offset),
      view: n(rowsHeight),
      ch: n(contentHeight),
      gy: n(g?.y),
      ry: n(r?.y),
      rh: n(r?.h),
    });
  }, [row, rows, groups, measured, rowsHeight, offset, contentHeight]);

  const pressRef = useRef(press);
  pressRef.current = press;
  // The screen passes presses only (not releases).
  useEffect(() => {
    keys.current = (eventType) => {
      const key = KEYS[eventType];
      if (key !== undefined) pressRef.current(key);
    };
    return () => {
      keys.current = null;
    };
  }, [keys]);
  useEffect(() => {
    const sub = addBackListener(() => {
      // What is over the sheet takes Back itself: not consumed here, so it reaches that handler.
      if (isCovered.current) return false;
      pressRef.current("back");
      return true;
    });
    return () => sub.remove();
  }, []);

  return (
    <SetPanel scrim>
      <View
        testID="settings-inner"
        style={styles.inner}
        aria-hidden={guideShown}
        onLayout={(e) => measure("inner", e.nativeEvent.layout.height)}
      >
        <View
          testID="settings-title"
          style={styles.title}
          onLayout={(e) => measure("title", e.nativeEvent.layout.height)}
        >
          <SetSheetHeader title="Settings" />
        </View>
        <View
          testID="settings-rows"
          style={[
            styles.rows,
            rowsHeight !== null && { height: rowsHeight, flex: 0 },
          ]}
        >
          <View
            testID="settings-content"
            style={[styles.content, { transform: [{ translateY: -offset }] }]}
            onLayout={(e) => setContentHeight(e.nativeEvent.layout.height)}
          >
            {groups.map((group) => (
              <View
                key={group.flag}
                testID={`settings-group-${group.flag}`}
                onLayout={(e) =>
                  places.current.set(`g:${group.flag}`, {
                    y: e.nativeEvent.layout.y,
                    h: e.nativeEvent.layout.height,
                  })
                }
              >
                {/* Said as a heading, in its own case (Fire `SectionFlag`). */}
                <Text
                  style={styles.flag}
                  role="heading"
                  aria-label={group.flag}
                >
                  {group.flag.toUpperCase()}
                </Text>
                {group.rows.map((r) => (
                  <View
                    key={r}
                    testID={`settings-row-${r}`}
                    onLayout={(e) =>
                      places.current.set(`r:${r}`, {
                        y: e.nativeEvent.layout.y,
                        h: e.nativeEvent.layout.height,
                      })
                    }
                  >
                    <SetRowBox
                      focused={row === r}
                      style={[styles.row, r === "familyCap" && styles.capRow]}
                    >
                      <Text
                        style={[
                          styles.label,
                          setRowText(width, row === r),
                          // Dimmed by colour, not alpha (Fire): the secondary colour keeps its contrast in Light.
                          isInert(r, family) && styles.inert,
                          r === "familyCap" && styles.capLabel,
                          r === "familyCap" &&
                            family?.known === false &&
                            styles.capDim,
                        ]}
                      >
                        {SETTINGS_LABELS[r]}
                      </Text>
                      {SETTINGS_KINDS[r] === "link" && (
                        <Text
                          style={[
                            styles.chevron,
                            row === r && styles.chevronOn,
                          ]}
                        >
                          ›
                        </Text>
                      )}
                      {r === "familyMode" && family !== undefined && (
                        <Text style={styles.value}>{familyValue(family)}</Text>
                      )}
                      {r === "familyCap" && family !== undefined && (
                        <CapSegments family={family} styles={styles} />
                      )}
                      {SETTINGS_KINDS[r] === "choice" && r !== "familyCap" && (
                        <SetValueDots
                          value={choiceValues[r] ?? ""}
                          count={PIP_COUNTS[r] ?? 0}
                          index={pipAt(r)}
                          focused={row === r}
                        />
                      )}
                      {SETTINGS_KINDS[r] === "action" && r !== "familyMode" && (
                        <SetKeyCap label="OK" round />
                      )}
                    </SetRowBox>
                    {isInert(r, family) ? (
                      <Text
                        style={styles.note}
                        onLayout={(e) => placeNote(r, e.nativeEvent.layout)}
                      >
                        {LOCKED_NOTE}
                      </Text>
                    ) : (
                      // Fire `SyncStatus`, in the locked note's style.
                      r === "update" &&
                      updateLine != null && (
                        <Text
                          style={styles.note}
                          onLayout={(e) => placeNote(r, e.nativeEvent.layout)}
                        >
                          {updateLine}
                        </Text>
                      )
                    )}
                  </View>
                ))}
              </View>
            ))}
          </View>
          {fades.top && (
            <EdgeFade
              edge="top"
              color={set.sheetTop}
              stripHeight={scaleFor(width)(FADE_STRIP)}
              id="settings-fade-top"
            />
          )}
          {fades.bottom && (
            <EdgeFade
              edge="bottom"
              color={set.sheetBottom}
              stripHeight={scaleFor(width)(FADE_STRIP)}
              id="settings-fade-bottom"
            />
          )}
        </View>
        <View
          testID="settings-foot"
          style={styles.bottom}
          onLayout={(e) => measure("foot", e.nativeEvent.layout.height)}
        >
          <HelpWell
            row={row}
            family={family}
            // Fire `spokenOf`: Update library's line is said in its value's place.
            choice={
              row === "update" ? (updateLine ?? undefined) : choiceValues[row]
            }
            styles={styles}
          />
          <View style={styles.hints}>
            <SetKeyHintRow pairs={hintsOf(row, family)} />
          </View>
        </View>
      </View>
      {guideShown && <UserGuide styles={styles} />}
    </SetPanel>
  );
}

// The user guide screen (Fire `GuideUserGuide`): the title, the QR code of the public guide on its own cream tile (the same in
// both themes: many cameras cannot read an inverted code), the line that says to scan it, the address, and Back. A screen
// reader hears one thing: what the code is and its address.
function UserGuide({ styles }: { styles: ReturnType<typeof stylesFor> }) {
  return (
    <View
      testID="user-guide"
      style={styles.guide}
      accessible
      aria-live="polite"
      aria-label="QR code for the user guide. The address is stationbreak.tv slash guide."
    >
      <SetPanelGround />
      <SetSheetHeader title="User guide" breadcrumb="Help" />
      <View style={styles.guideBody}>
        <Svg
          width={styles.qr.width}
          height={styles.qr.width}
          viewBox={`0 0 ${QR_SIDE} ${QR_SIDE}`}
        >
          <Path fill={QR_TILE} d={`M0,0h${QR_SIDE}v${QR_SIDE}h-${QR_SIDE}z`} />
          <Path fill={QR_INK} d={QR_PATH} />
        </Svg>
        <Text style={styles.wellText}>Scan this with your phone’s camera.</Text>
        <Text numberOfLines={1} style={styles.url}>
          stationbreak.tv/guide
        </Text>
      </View>
      <SetKeyHintRow pairs={[backHint("Close")]} />
    </View>
  );
}

// The help well (Fire `HelpWell`): what the row under the D-pad does, in secondary text above the hint row. It keeps two lines of room whatever
// it says (even empty) so the rows above never jump. A screen reader hears the row's label, value and explainer, polite, as focus moves.
function HelpWell({
  row,
  family,
  choice,
  styles,
}: {
  row: SettingsRow;
  family: FamilyView | undefined;
  choice: string | undefined;
  styles: ReturnType<typeof stylesFor>;
}) {
  const help = helpOf(row, family);
  const spoken = spokenHelp(row, family, choice);
  return (
    <View style={styles.well}>
      {help !== null && (
        <Text
          style={styles.wellText}
          aria-label={spoken ?? undefined}
          aria-live="polite"
        >
          {help.text}
        </Text>
      )}
    </View>
  );
}

// The cap row's three words as Fire's segmented `CapRow` (Tots | Kids | Teens): the chosen one filled, none while the lock is unknown,
// when the row is dimmed.
function CapSegments({
  family,
  styles,
}: {
  family: FamilyView;
  styles: ReturnType<typeof stylesFor>;
}) {
  const { words, selected } = capOptions(family);
  return words.map((word, i) => (
    <View
      key={word}
      style={[styles.capSegment, i === selected && styles.capSegmentOn]}
    >
      <Text
        style={[
          styles.capWord,
          selected === null && styles.capDim,
          i === selected && styles.capWordOn,
        ]}
      >
        {word}
      </Text>
    </View>
  ));
}

// Sized like the guide and the question: written for a 1920-wide screen and scaled by the real width (layout/designScale.ts).
function stylesFor(width: number, insets: Insets, set: SetColors) {
  const s = scaleFor(width);
  const dp = dpFor(width);
  const sentence = setRole("sentence", width);
  // Fire `guideProse`: 1.2x the size.
  const prose = (sentence.fontSize ?? 0) * 1.2;
  return StyleSheet.create({
    // The gap under the title is padding, so the title's measured height (`rowsHeightFor`) includes it.
    title: { paddingBottom: dp(4) },
    // Fire `breadcrumb`'s face: Vega's one page keeps its groups, so each is headed in the jade highlight.
    flag: {
      fontFamily: setFontFor("PlusJakartaSans", "700"),
      fontSize: dp(12),
      color: set.jadeHighlight,
      paddingHorizontal: dp(10),
      marginTop: dp(4),
    },
    // Fire `SettingsLine`: 48 dp at least, 10 by 6 dp inside, 2 dp apart.
    row: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: dp(48),
      paddingVertical: dp(6),
      paddingHorizontal: dp(10),
      marginTop: dp(2),
    },
    // The label takes what the value leaves and WRAPS (Fire: the label is the row's weighted part; a long one such as "When changing channel"
    // beside "Stand-by card" runs onto a second line, never into the value or off the sheet). A gap keeps them apart.
    label: { flex: 1, marginRight: dp(12), color: set.textPrimary },
    inert: { color: set.textSecondary },
    // The value and the link's chevron keep their size and sit at the right.
    value: {
      flexShrink: 0,
      color: set.textPrimary,
      fontFamily: setFontFor("PlusJakartaSans", "700"),
      fontSize: dp(14),
    },
    // Fire `CapRow`: 4 dp above and below, 8 dp between its items, each word on a 6 dp round ground of 8 by 2 dp. The label does not
    // fill the row, so the words follow it.
    capRow: { paddingVertical: dp(4) },
    capLabel: { flex: undefined, flexShrink: 1, marginRight: 0 },
    capSegment: {
      flexShrink: 0,
      marginLeft: dp(8),
      paddingHorizontal: dp(8),
      paddingVertical: dp(2),
      borderRadius: dp(6),
      backgroundColor: set.panel,
    },
    capSegmentOn: { backgroundColor: set.textPrimary },
    capWord: {
      color: set.textPrimary,
      fontFamily: setFontFor("PlusJakartaSans", "600"),
      fontSize: dp(14),
    },
    capWordOn: { color: set.chassis },
    // Fire `DIMMED_ALPHA`: the cap row until the stored lock has been read.
    capDim: { opacity: 0.7 },
    // Fire `LockedNote`: one line under a row Family Mode has switched off.
    note: {
      ...sentence,
      lineHeight: prose,
      color: set.textSecondary,
      marginTop: dp(2),
      paddingHorizontal: dp(10),
    },
    chevron: {
      flexShrink: 0,
      color: set.textSecondary,
      fontFamily: setFontFor("PlusJakartaSans", "500"),
      fontSize: dp(20),
    },
    chevronOn: { color: set.focusAmber },
    // The rows take what the title and the foot leave and scroll (Fire: a weighted, scrolling column), so the well and hints are always on screen.
    inner: { flex: 1 },
    rows: { flex: 1, overflow: "hidden" },
    // The content takes its own height (not the window's) and is moved by `translateY`.
    content: { position: "absolute", left: 0, right: 0, top: 0, gap: s(4) },
    // The well and the hint row sit together at the foot of the sheet. The well reserves two lines (Fire `RESERVED_LINES`).
    bottom: { flexShrink: 0, paddingTop: dp(4) },
    well: {
      minHeight: dp(33.6),
      paddingHorizontal: dp(10),
      marginBottom: dp(4),
    },
    // Fire: a seam rule above the hints (SPEC 3.8).
    hints: {
      paddingLeft: dp(10),
      paddingTop: dp(4),
      borderTopWidth: dp(0.75),
      borderTopColor: set.seam,
    },
    wellText: { ...sentence, lineHeight: prose, color: set.textSecondary },
    // The user guide's screen covers the sheet, with its padding (Fire `QrGap` 12 dp, the code 222 dp, the address 20 sp).
    guide: {
      position: "absolute",
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      paddingLeft: insets.left,
      paddingTop: insets.top,
      paddingBottom: insets.bottom,
      paddingRight: dp(16),
      backgroundColor: set.sheetBottom,
    },
    guideBody: { flex: 1, alignItems: "center", gap: dp(12) },
    qr: { width: dp(222) },
    url: {
      color: set.textPrimary,
      fontFamily: setFontFor("PlusJakartaSans", "500"),
      fontSize: dp(20),
    },
  });
}
