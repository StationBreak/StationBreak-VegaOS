import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { scaleFor } from "../layout/designScale";
import { useScreenFit, useSafeInsets } from "../layout/ScreenFitContext";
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
  const styles = useMemo(() => stylesFor(width, insets), [width, insets]);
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
      // Screen fit cycles its own value (a row of the sheet's own); every other row is the screen's to do.
      if (result.effect === "screenFit") {
        const now = fitNow.current;
        now.setFit(nextFit(now.fit));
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
                <Text style={styles.label}>›</Text>
              )}
              {SETTINGS_KINDS[r] === "choice" && (
                <Text style={styles.value}>{SCREEN_FIT_LABELS[fit]}</Text>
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
function stylesFor(width: number, insets: Insets) {
  const s = scaleFor(width);
  return StyleSheet.create({
    panel: {
      position: "absolute",
      left: 0,
      top: 0,
      bottom: 0,
      // The panel runs to the screen's edge; what is on it keeps to the safe area (screen fit), and its inner width stays what it was.
      width: s(592) + insets.left,
      paddingLeft: insets.left,
      paddingTop: insets.top,
      paddingBottom: insets.bottom,
      paddingRight: s(48),
      backgroundColor: "rgba(8, 10, 18, 0.96)",
    },
    title: { color: "#FFFFFF", fontSize: s(44), fontWeight: "700" },
    flag: {
      color: "#C9CDD6",
      fontSize: s(22),
      letterSpacing: s(2),
      marginTop: s(32),
    },
    row: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: s(14),
      paddingHorizontal: s(20),
      marginTop: s(8),
      borderWidth: s(3),
      borderColor: "transparent",
      borderRadius: s(8),
    },
    value: { color: "#C9CDD6", fontSize: s(32), fontWeight: "600" },
    label: { color: "#FFFFFF", fontSize: s(32), fontWeight: "600" },
    focused: {
      borderColor: "#FFFFFF",
      backgroundColor: "rgba(255,255,255,0.14)",
    },
    hints: { marginTop: "auto" },
    hint: { color: "#C9CDD6", fontSize: s(24), marginTop: s(6) },
  });
}
