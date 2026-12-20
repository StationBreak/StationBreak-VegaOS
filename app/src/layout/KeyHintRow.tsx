import React, { useMemo, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { Text } from "./Text";
import { scaleFor } from "./designScale";
import { useGuideColors } from "./GuideThemeContext";
import type { GuideColors } from "./guideTheme";
import {
  hintRank,
  spokenHint,
  visibleHints,
  type KeyHintPair,
} from "./keyHints";
import { guideText } from "./typography";

// Fire's hint row (core/ui KeyHint.kt at v1.0.0, DESIGN.md "Key Hints"): each pair is a key cap, the key's name in a 1 dp outline with 3 dp
// corners, then what it does in the quieter text colour; OK is the one round cap. Fire's dp are drawn at its density of 2 (design pixels).
// The cap is the key's name drawn in an outline, so it is a View with a border, not an SVG.

/**
 * A sheet's hint row, read out as one line. An empty row draws nothing. With `fit` the row drops whole pairs, lowest-ranked first (Menu, then
 * Left and Right, then OK; Back stays), when it is too narrow for all of them, instead of clipping the last at the edge (Fire `HintFlow`). The
 * read-out stays the whole row's.
 */
export function KeyHintRow({
  pairs,
  fit,
}: {
  pairs: readonly KeyHintPair[];
  fit?: boolean;
}) {
  const colors = useGuideColors();
  const { width } = useWindowDimensions();
  const styles = useMemo(() => stylesFor(width, colors), [width, colors]);
  // The row's room and each pair's own width, as the views report them; none until measured, and then every pair shows.
  const [room, setRoom] = useState<number | null>(null);
  const [widths, setWidths] = useState<Record<string, number>>({});
  if (pairs.length === 0) return null;
  const measured = pairs.every((p) => widths[p.key] !== undefined);
  const shown =
    fit === true && room !== null && measured
      ? visibleHints(
          pairs.map((p) => widths[p.key]),
          pairs.map(hintRank),
          scaleFor(width)(40),
          room,
        )
      : pairs.map(() => true);
  const pairView = (p: KeyHintPair) => (
    <View style={styles.pair}>
      <CapText label={p.key} round={p.round === true} styles={styles} />
      <Text style={styles.action} numberOfLines={1}>
        {p.action}
      </Text>
    </View>
  );
  return (
    <View
      accessible
      aria-label={spokenHint(pairs)}
      style={styles.row}
      testID="key-hint-row"
      onLayout={
        fit === true ? (e) => setRoom(e.nativeEvent.layout.width) : undefined
      }
    >
      {pairs.map(
        (p, i) =>
          shown[i] && (
            <View key={p.key} style={styles.pair} testID="key-hint">
              <CapText label={p.key} round={p.round === true} styles={styles} />
              <Text style={styles.action} numberOfLines={1}>
                {p.action}
              </Text>
            </View>
          ),
      )}
      {fit === true && (
        // Each pair at its natural width, out of sight, so a dropped pair's width is known when the room grows again.
        <View style={styles.measure} pointerEvents="none" aria-hidden={true}>
          {pairs.map((p) => (
            <View
              key={p.key}
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                setWidths((now) =>
                  now[p.key] === w ? now : { ...now, [p.key]: w },
                );
              }}
            >
              {pairView(p)}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function CapText({
  label,
  round,
  styles,
}: {
  label: string;
  round: boolean;
  styles: ReturnType<typeof stylesFor>;
}) {
  return (
    <Text
      style={[styles.cap, round ? styles.round : styles.square]}
      numberOfLines={1}
    >
      {label}
    </Text>
  );
}

/** One key cap alone (Fire `KeyCap`): the key's name in an outline, round for OK; the action rows of the Settings sheet end in one. */
export function KeyCap({ label, round }: { label: string; round?: boolean }) {
  const colors = useGuideColors();
  const { width } = useWindowDimensions();
  const styles = useMemo(() => stylesFor(width, colors), [width, colors]);
  return <CapText label={label} round={round === true} styles={styles} />;
}

function stylesFor(width: number, colors: GuideColors) {
  const s = scaleFor(width);
  return StyleSheet.create({
    // Fire: HintMinHeight 20 dp, HintPairGap 20 dp.
    row: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: s(40),
      columnGap: s(40),
    },
    pair: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
    // The pairs' natural widths: laid out far wider than any row, out of sight and out of the row's flow.
    measure: {
      position: "absolute",
      left: 0,
      top: 0,
      width: 4000,
      flexDirection: "row",
      opacity: 0,
    },
    // Fire: 10 sp SemiBold, a 16 dp minimum, a 1 dp outline; the text is centred in the cap.
    cap: {
      ...guideText("600"),
      color: colors.textPrimary,
      fontSize: s(20),
      minHeight: s(32),
      lineHeight: s(30),
      textAlign: "center",
      borderWidth: s(2),
      borderColor: colors.keyCapStroke,
    },
    square: { borderRadius: s(6), paddingHorizontal: s(12) },
    // A circle on Fire's compose (CircleShape) is a pill on a cap wider than it is tall.
    round: { borderRadius: s(100), paddingHorizontal: s(8) },
    action: {
      ...guideText("400"),
      color: colors.textSecondary,
      fontSize: s(20),
      marginLeft: s(12),
    },
  });
}
