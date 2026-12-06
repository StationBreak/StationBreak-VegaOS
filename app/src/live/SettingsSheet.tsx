import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { scaleFor } from "../layout/designScale";
import { leftPanelStyle } from "../layout/fitLayout";
import { useChannelChange } from "../layout/ChannelChangeContext";
import {
  CHANNEL_CHANGE_LABELS,
  nextChannelChange,
} from "../layout/channelChange";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { useScreenFit, useSafeInsets } from "../layout/ScreenFitContext";
import {
  GUIDE_THEME_LABELS,
  nextTheme,
  type GuideColors,
} from "../layout/guideTheme";
import { SCREEN_FIT_LABELS, nextFit, type Insets } from "../layout/screenFit";
import {
  SETTINGS_KINDS,
  SETTINGS_LABELS,
  groupsFor,
  openSheet,
  pressSheet,
  rowsOf,
  type SettingsRow,
  type SheetKey,
  type SheetState,
} from "./settingsSheet";

// The guide's Settings sheet, drawn over the guide (Fire: GuideSettingsSheet.kt at 94c4c413). Its rows come from `settingsSheet.ts`; it
// holds the keys while it is the top of the stack, and leaves them (and Back) to what is over it (`covered`: the sign-out question). The
// remote's keys reach it through `keys`, which the live screen (the one place that listens to the remote) calls with each press.

const KEYS: Readonly<Record<string, SheetKey>> = {
  up: "up",
  down: "down",
  select: "select",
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
}

export function SettingsSheet({
  onClose,
  onRow,
  keys,
  covered,
  libraries,
}: SettingsSheetProps) {
  const groups = useMemo(() => groupsFor({ libraries }), [libraries]);
  const rows = useMemo(() => rowsOf(groups), [groups]);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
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
  const { theme, setTheme, colors } = useGuideTheme();
  const themeNow = useRef({ theme, setTheme });
  themeNow.current = { theme, setTheme };
  // The value each choice row shows.
  const choiceValues: Partial<Record<SettingsRow, string>> = {
    appearance: GUIDE_THEME_LABELS[theme],
    screenFit: SCREEN_FIT_LABELS[fit],
    channelChange: CHANNEL_CHANGE_LABELS[change],
  };
  const styles = useMemo(
    () => stylesFor(width, insets, colors),
    [width, insets, colors],
  );
  const close = useRef(onClose);
  close.current = onClose;
  const choose = useRef(onRow);
  choose.current = onRow;
  const isCovered = useRef(covered === true);
  isCovered.current = covered === true;

  const press = (key: SheetKey) => {
    if (isCovered.current) return;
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
      } else choose.current(result.effect);
    }
  };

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
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      // What is over the sheet takes Back itself: not consumed here, so it reaches that handler.
      if (isCovered.current) return false;
      pressRef.current("back");
      return true;
    });
    return () => sub.remove();
  }, []);

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Settings</Text>
      {groups.map((group) => (
        <View key={group.flag}>
          <Text style={styles.flag}>{group.flag.toUpperCase()}</Text>
          {group.rows.map((r) => (
            <View key={r} style={[styles.row, row === r && styles.focused]}>
              <Text style={styles.label}>{SETTINGS_LABELS[r]}</Text>
              {SETTINGS_KINDS[r] === "link" && (
                <Text style={styles.chevron}>›</Text>
              )}
              {SETTINGS_KINDS[r] === "choice" && (
                <Text style={styles.value}>{choiceValues[r]}</Text>
              )}
            </View>
          ))}
        </View>
      ))}
      <View style={styles.hints}>
        <Text style={styles.hint}>OK Choose</Text>
        <Text style={styles.hint}>Back Close</Text>
      </View>
    </View>
  );
}

// Sized like the guide and the question: written for a 1920-wide screen and scaled by the real width (layout/designScale.ts).
function stylesFor(width: number, insets: Insets, colors: GuideColors) {
  const s = scaleFor(width);
  return StyleSheet.create({
    panel: {
      position: "absolute",
      left: 0,
      top: 0,
      bottom: 0,
      ...leftPanelStyle(s, insets),
      backgroundColor: colors.sheet,
    },
    title: { color: colors.textPrimary, fontSize: s(44), fontWeight: "700" },
    flag: {
      color: colors.sectionFlag,
      fontSize: s(22),
      letterSpacing: s(2),
      marginTop: s(32),
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: s(14),
      paddingHorizontal: s(20),
      marginTop: s(8),
      borderWidth: s(3),
      borderColor: "transparent",
      borderRadius: s(8),
    },
    // The label takes what the value leaves and WRAPS (Fire: the label is the row's weighted part; a long one such as "When changing channel"
    // beside "Stand-by card" runs onto a second line, never into the value or off the sheet). A gap keeps them apart.
    label: {
      flex: 1,
      marginRight: s(16),
      color: colors.textPrimary,
      fontSize: s(32),
      fontWeight: "600",
    },
    // The value and the link's chevron keep their size and sit at the right.
    value: {
      flexShrink: 0,
      color: colors.textSecondary,
      fontSize: s(32),
      fontWeight: "600",
    },
    chevron: {
      flexShrink: 0,
      color: colors.textPrimary,
      fontSize: s(32),
      fontWeight: "600",
    },
    // A ring marks the focus, not only a colour.
    focused: { borderColor: colors.focusFill, backgroundColor: colors.page },
    hints: { marginTop: "auto" },
    hint: { color: colors.textSecondary, fontSize: s(24), marginTop: s(6) },
  });
}
