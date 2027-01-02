import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { scaleFor } from "../layout/designScale";
import { EdgeFade } from "../layout/EdgeFade";
import { sheetEdgeLine } from "../layout/fitLayout";
import {
  GuideColorsOverride,
  useGuideTheme,
} from "../layout/GuideThemeContext";
import { SHEET_SCRIM, type GuideColors } from "../layout/guideTheme";
import { KeyHintRow } from "../layout/KeyHintRow";
import { backHint } from "../layout/keyHints";
import { useSafeInsets } from "../layout/ScreenFitContext";
import type { Insets } from "../layout/screenFit";
import { Text } from "../layout/Text";
import { setFontFor, SET_TABULAR } from "../layout/setType";
import { guideProse } from "../layout/typography";
import { FADE_STRIP } from "../live/settingsSheet";
import { addBackListener } from "../stan/openingGate";
import type { MovedChannel } from "./movedNote";
import { SET_LOOK } from "./setLook";

// The note of channels moved to their band's floor, a sheet on the right over the dimmed guide (Fire `GuideMovedNote`,
// whose words these are). Its one stop is OK: OK and Back close it, Up and Down scroll past the first four rows,
// with a fade at an edge with more beyond it (Fire `scrollEdgeFade`).

const TITLE_ONE = "A channel moved";
const TITLE_MANY = "Channels moved";
export const MOVED_REASON =
  "Channels now keep to the band that fits what they show. These were below theirs, so they moved up. Nothing was removed.";

// A row and the gap under it, in the 1920-wide design's pixels: one press of Up or Down.
const ROW = 72;
const GAP = 8;
const VISIBLE_ROWS = 4;
const HINTS = [backHint("Close")];

export interface MovedNoteProps {
  readonly moved: readonly MovedChannel[];
  /** OK or Back, once. */
  readonly onDone: () => void;
  /** The live screen's door for the remote's presses, as the sign-out question's. */
  readonly keys: React.MutableRefObject<((eventType: string) => void) | null>;
}

export function MovedNote({ moved, onDone, keys }: MovedNoteProps) {
  const { width } = useWindowDimensions();
  const insets = useSafeInsets();
  const colors = SET_LOOK[useGuideTheme().theme];
  const styles = stylesFor(width, insets, colors);
  const title = moved.length === 1 ? TITLE_ONE : TITLE_MANY;
  const spoken = moved.map(
    (c) => `${c.name}, was channel ${c.from}, now channel ${c.to}`,
  );

  const list = useRef<ScrollView>(null);
  // The first row in view; the rows are one height, so it says what the window has above and below.
  const [first, setFirst] = useState(0);
  const last = Math.max(0, moved.length - VISIBLE_ROWS);
  const scrollBy = (rows: number) => {
    const next = Math.min(last, Math.max(0, first + rows));
    setFirst(next);
    list.current?.scrollTo({
      y: next * scaleFor(width)(ROW + GAP),
      animated: true,
    });
  };

  // A turn later, so the press that closes it is not also the guide's.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const dismiss = () => {
    timer.current ??= setTimeout(() => done.current(), 0);
  };
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const press = useRef<(eventType: string) => void>(() => undefined);
  press.current = (eventType) => {
    if (eventType === "select") dismiss();
    else if (eventType === "up") scrollBy(-1);
    else if (eventType === "down") scrollBy(1);
  };
  useEffect(() => {
    keys.current = (eventType) => press.current(eventType);
    const sub = addBackListener(() => {
      dismiss();
      return true;
    });
    return () => {
      keys.current = null;
      sub.remove();
    };
  }, [keys]);

  // Said once, when it shows.
  const announcement = [title, MOVED_REASON, ...spoken].join(". ");
  const said = useRef(announcement);
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(said.current);
  }, []);

  return (
    <View style={styles.scrim}>
      <View style={styles.sheet}>
        <Text style={styles.title} role="heading" numberOfLines={2}>
          {title}
        </Text>
        <Text style={styles.reason}>{MOVED_REASON}</Text>
        <View style={styles.list}>
          <ScrollView ref={list} showsVerticalScrollIndicator={false}>
            {moved.map((c, i) => (
              <View
                key={`${c.to} ${c.name}`}
                style={styles.row}
                accessible
                aria-label={spoken[i]}
              >
                <Text style={styles.name} numberOfLines={1}>
                  {c.name}
                </Text>
                <Text style={styles.numbers} numberOfLines={1}>
                  {`${c.from} → ${c.to}`}
                </Text>
              </View>
            ))}
          </ScrollView>
          {(["top", "bottom"] as const).map((edge) =>
            (edge === "top" ? first > 0 : first < last) ? (
              <EdgeFade
                key={edge}
                edge={edge}
                color={colors.sheet}
                stripHeight={scaleFor(width)(FADE_STRIP)}
                id={`moved-fade-${edge}`}
              />
            ) : null,
          )}
        </View>
        <Text style={styles.ok} role="button" aria-selected>
          OK
        </Text>
        <View style={styles.hints}>
          <GuideColorsOverride colors={colors}>
            <KeyHintRow pairs={HINTS} />
          </GuideColorsOverride>
        </View>
      </View>
    </View>
  );
}

// Sized like the guide: written for a 1920-wide screen and scaled by the real width (layout/designScale.ts).
function stylesFor(width: number, insets: Insets, colors: GuideColors) {
  const s = scaleFor(width);
  return StyleSheet.create({
    scrim: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: SHEET_SCRIM,
    },
    // Fire's `SheetMeasures`, two design pixels to the sp: 380 dp wide to the safe area's edge, 16 dp of padding.
    sheet: {
      position: "absolute",
      right: 0,
      top: 0,
      bottom: 0,
      width: s(760) + insets.right,
      paddingLeft: s(32),
      paddingRight: insets.right + s(32),
      paddingTop: insets.top + s(32),
      paddingBottom: insets.bottom + s(32),
      backgroundColor: colors.sheet,
      ...sheetEdgeLine(s, colors, "Left"),
    },
    title: {
      color: colors.textPrimary,
      fontSize: s(48),
      lineHeight: s(56),
      fontFamily: setFontFor("Jost", "600"),
    },
    reason: {
      color: colors.textSecondary,
      ...guideProse(s(32)),
      fontFamily: setFontFor("PlusJakartaSans", "400"),
      marginTop: s(24),
    },
    list: {
      flexGrow: 0,
      flexShrink: 1,
      maxHeight: s(VISIBLE_ROWS * (ROW + GAP) - GAP),
      marginTop: s(24),
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: s(24),
      height: s(ROW),
      marginBottom: s(GAP),
      paddingHorizontal: s(20),
    },
    name: {
      flex: 1,
      color: colors.textPrimary,
      ...guideProse(s(32)),
      fontFamily: setFontFor("PlusJakartaSans", "500"),
    },
    numbers: {
      minWidth: s(192),
      textAlign: "right",
      color: colors.textPrimary,
      fontSize: s(32),
      fontFamily: setFontFor("Jost", "500"),
      ...SET_TABULAR,
    },
    ok: {
      alignSelf: "flex-start",
      minWidth: s(144),
      textAlign: "center",
      color: colors.textPrimary,
      fontSize: s(32),
      lineHeight: s(40),
      fontFamily: setFontFor("PlusJakartaSans", "600"),
      paddingVertical: s(14),
      paddingHorizontal: s(20),
      marginTop: s(24),
      borderWidth: s(3),
      borderRadius: s(8),
      borderColor: colors.focusFill,
      backgroundColor: colors.page,
    },
    hints: { marginTop: "auto" },
  });
}
