// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { addBackListener } from "../stan/openingGate";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { SetKeyHintRow } from "../set/SetKeyHints";
import { SetPanel, SetSheetHeader } from "../set/SetPanel";
import { backHint, okHint } from "../layout/keyHints";
import { Text } from "../layout/Text";
import { setFontFor, setRole } from "../layout/setType";
import { SetRowBox } from "../set/SetRow";
import { FAMILY_CAP_CHANNELS } from "@stationbreak/core";
import { dpFor } from "../layout/designScale";
import { useGuideTheme } from "../layout/GuideThemeContext";
import { SET_COLORS, type SetColors } from "../layout/setTheme";
import { digitOf } from "../live/liveKeys";
import {
  FORGOT_LABEL,
  PIN_LENGTH,
  PIN_PROMPTS,
  PIN_TITLES,
  answered,
  deleteDigit,
  isForgettable,
  padRows,
  noticeText,
  spokenOf,
  padKey,
  startPin,
  typeDigit,
  unlocked,
  type PadAnswer,
  type PinEntry,
  type PinPurpose,
  type PinStep,
  type PinSubmit,
} from "./pinPad";
import type { KidsCap } from "@stationbreak/core";
import { KidsPinReset } from "./KidsPinReset";
import type { PinRecovery, PinRecoveryRun } from "./pinRecovery";
import { resetKey, type ResetState } from "./pinReset";

// The Family Mode PIN pad, drawn over the Settings sheet in its place as the sign-out question is (Fire: `GuideKidsPin.kt`, `KidsPin.kt` at
// 07fbfd66): a left sheet with its title, what it asks for now, a dot for each digit (filled once typed, never the digit), what the last answer
// said, the pad (two rows of five digits, Delete across the foot) and the hint row. The key under the D-pad has a ring; the focus is the
// pad's state, not the platform's. Keys reach it through `keys` (the live screen is the one listener for the remote); Back cancels at any
// time, also while an answer is awaited. Nothing here logs, and no PIN is kept beyond the entry: the pad is gone when it is done or cancelled.

const KEYS: Readonly<
  Record<string, "up" | "down" | "left" | "right" | "select">
> = { up: "up", down: "down", left: "left", right: "right", select: "select" };

export interface KidsPinPadProps {
  readonly purpose: PinPurpose;
  /** The cap a `cap` pad asks for. */
  readonly cap: KidsCap | null;
  /** Asks the lock for what the pad asked; never rejects. */
  readonly submit: (request: PinSubmit) => Promise<PadAnswer>;
  /**
   * Starts the reset of a forgotten PIN (`pinRecovery.ts`); `onStep` hears each step. Forgot PIN? is not on the pad without it. The pad gives
   * way to the reset screen, and Back or a finished reset closes both.
   */
  readonly recover?: (onStep: (step: PinRecovery) => void) => PinRecoveryRun;
  /** The pad is done (the lock said ok) or cancelled (Back): it goes. */
  readonly onClose: () => void;
  /** The live screen's door for the remote's presses: set while the pad is up, cleared when it goes. */
  readonly keys: React.MutableRefObject<((eventType: string) => void) | null>;
}

export function KidsPinPad({
  purpose,
  cap,
  submit,
  recover,
  onClose,
  keys,
}: KidsPinPadProps) {
  const { width } = useWindowDimensions();
  const set = SET_COLORS[useGuideTheme().theme];
  const styles = useMemo(() => stylesFor(width, set), [width, set]);
  const [entry, setEntry] = useState<PinEntry>(() => startPin(purpose, cap));
  const now = useRef(entry);
  now.current = entry;
  // Each ask is one turn: an answer that comes after the pad has gone, or after another ask, is dropped.
  const turn = useRef(0);
  const closed = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  const ask = useRef(submit);
  ask.current = submit;

  // The reset of a forgotten PIN, in the pad's place while it is up: `null` is the pad, `{ state }` the reset and what it last said.
  const [reset, setReset] = useState<{ state: ResetState } | null>(null);
  const resetNow = useRef(reset);
  resetNow.current = reset;
  const run = useRef<PinRecoveryRun | null>(null);
  const start = useRef(recover);
  start.current = recover;
  // Each request is one turn: a step of one that was replaced or closed is dropped.
  const request = useRef(0);
  const startReset = () => {
    run.current?.cancel();
    const mine = ++request.current;
    const waiting = { state: null as ResetState };
    resetNow.current = waiting;
    setReset(waiting);
    run.current =
      start.current?.((step) => {
        if (request.current !== mine) return;
        const next = { state: step };
        resetNow.current = next;
        setReset(next);
      }) ?? null;
  };

  // The last key was a digit typed: the key under the D-pad is then not read out (with the D-pad it IS the digit just typed). Stays until the
  // next move or Delete, so the answer to the last digit does not say it either.
  const [justTyped, setJustTyped] = useState(false);
  const apply = (step: PinStep) => {
    const next = step.entry;
    if (next === null) return;
    now.current = next;
    setEntry(next);
    if (step.submit !== undefined) {
      const mine = ++turn.current;
      void ask.current(step.submit).then((answer) => {
        if (closed.current || turn.current !== mine) return;
        const after = answered(now.current, answer);
        if (after === null) {
          closed.current = true;
          close.current();
          return;
        }
        now.current = after;
        setEntry(after);
      });
    }
  };

  const pressRef = useRef<(eventType: string) => void>(() => undefined);
  pressRef.current = (eventType: string) => {
    if (resetNow.current !== null) {
      // The reset's keys: OK closes after it worked and asks again after it did not; nothing else is read.
      if (eventType === "select") {
        const what = resetKey(resetNow.current.state, "select");
        if (what === "close") {
          closed.current = true;
          close.current();
        } else if (what === "again") startReset();
      }
      return;
    }
    const key = KEYS[eventType];
    if (key !== undefined) {
      const step = padKey(now.current, key);
      if (key === "select") {
        setJustTyped(
          now.current.focus !== "delete" && now.current.stage !== "turnOn",
        );
      } else if (step.entry?.focus !== now.current.focus) {
        // A move that really moved the focus: the key under it is read again. At an edge nothing moved, and the flag stays.
        setJustTyped(false);
      }
      if (step.forgot === true && start.current !== undefined) {
        startReset();
        return;
      }
      apply(step);
      return;
    }
    const digit = digitOf(eventType);
    if (digit !== null) {
      setJustTyped(true);
      apply(typeDigit(now.current, digit));
    } else if (/^(delete|backspace|del)$/i.test(eventType)) {
      // The remote's Delete key leaves the focus where it was (on the digit just typed, with the D-pad), so it leaves the flag alone too.
      apply(deleteDigit(now.current));
    }
  };
  useEffect(() => {
    keys.current = (eventType) => pressRef.current(eventType);
    return () => {
      keys.current = null;
    };
  }, [keys]);
  // Back cancels, at any time (also while an answer is awaited), and is always consumed.
  useEffect(() => {
    const sub = addBackListener(() => {
      closed.current = true;
      run.current?.cancel();
      close.current();
      return true;
    });
    return () => sub.remove();
  }, []);
  // Gone with the pad (a closed settings sheet): the request stops.
  useEffect(() => () => run.current?.cancel(), []);
  // The lockout passes: the pad takes PINs again.
  const lockedFor =
    entry.notice?.kind === "lockedOut" ? entry.notice.remainingMs : null;
  useEffect(() => {
    if (lockedFor === null) return undefined;
    const timer = setTimeout(
      () => {
        const next = unlocked(now.current);
        now.current = next;
        setEntry(next);
      },
      Math.max(0, lockedFor),
    );
    return () => clearTimeout(timer);
  }, [lockedFor]);

  const capLine =
    entry.purpose === "cap" && entry.cap !== null
      ? FAMILY_CAP_CHANNELS[entry.cap]
      : null;
  if (reset !== null) return <KidsPinReset state={reset.state} />;
  const forgettable = isForgettable(entry) && recover !== undefined;
  return (
    <SetPanel
      accessible
      aria-label={spokenOf(entry, capLine, !justTyped)}
      aria-live="polite"
    >
      <SetSheetHeader
        title={PIN_TITLES[entry.purpose]}
        breadcrumb="Family Mode"
      />
      {capLine !== null && <Text style={styles.cap}>{capLine}</Text>}
      {/* The prompt and the dots are said once, by the root's description above (what is asked while no digit is typed, and how many digits). */}
      <Text style={styles.prompt} aria-hidden={true}>
        {PIN_PROMPTS[entry.stage]}
      </Text>
      <View style={styles.dots} aria-hidden={true}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <View
            key={i}
            style={[styles.dot, i < entry.digits.length && styles.dotFilled]}
          />
        ))}
      </View>
      <View style={styles.noticeRoom}>
        {entry.notice !== null && (
          <Text style={styles.notice}>{noticeText(entry.notice)}</Text>
        )}
      </View>
      <View style={styles.pad}>
        {padRows(forgettable).map((row, r) => (
          <View key={r} style={styles.padRow}>
            {row.map((key) => (
              <SetRowBox
                key={key}
                focused={key === entry.focus}
                style={[
                  styles.key,
                  (key === "delete" || key === "forgot") && styles.keyWide,
                ]}
                role="button"
                aria-label={keyLabel(key)}
                aria-selected={key === entry.focus}
              >
                <Text style={styles.keyText}>{keyLabel(key)}</Text>
              </SetRowBox>
            ))}
          </View>
        ))}
      </View>
      <View style={styles.hints}>
        <SetKeyHintRow
          pairs={[
            okHint(entry.stage === "turnOn" ? "Try again" : "Type"),
            backHint("Cancel"),
          ]}
        />
      </View>
    </SetPanel>
  );
}

const keyLabel = (key: string): string =>
  key === "delete" ? "Delete" : key === "forgot" ? FORGOT_LABEL : key;

// Sized like the sheet and the question: written for a 1920-wide screen and scaled by the real width (layout/designScale.ts).
function stylesFor(width: number, set: SetColors) {
  const dp = dpFor(width);
  const sentence = setRole("sentence", width);
  // Fire `guideProse`: 1.2x the size.
  const prose = (sentence.fontSize ?? 0) * 1.2;
  return StyleSheet.create({
    // Fire `GuideKidsPin` in the set's look: the cap line 13 sp, the prompt and the notice 14 sp.
    cap: {
      ...setRole("subLine", width),
      color: set.textSecondary,
      marginTop: dp(6),
      paddingHorizontal: dp(10),
    },
    prompt: {
      ...sentence,
      lineHeight: prose,
      color: set.textPrimary,
      marginTop: dp(12),
      textAlign: "center",
    },
    dots: {
      flexDirection: "row",
      justifyContent: "center",
      columnGap: dp(12),
      marginTop: dp(12),
    },
    dot: {
      width: dp(12),
      height: dp(12),
      borderRadius: dp(12) / 2,
      borderWidth: dp(1.5),
      borderColor: set.textSecondary,
    },
    dotFilled: {
      backgroundColor: set.textPrimary,
      borderColor: set.textPrimary,
    },
    // A room of its own, so the pad does not move when the notice comes and goes.
    noticeRoom: {
      minHeight: dp(36),
      justifyContent: "center",
      marginVertical: dp(4),
    },
    notice: {
      ...sentence,
      lineHeight: prose,
      color: set.textPrimary,
      textAlign: "center",
    },
    // Fire `PinPad`: 56 by 36 dp keys 4 dp apart, each a set row; Delete and Forgot PIN? span the five columns.
    pad: { alignItems: "center", rowGap: dp(4) },
    padRow: { flexDirection: "row", columnGap: dp(4) },
    key: {
      width: dp(56),
      minHeight: dp(36),
      alignItems: "center",
      justifyContent: "center",
    },
    keyWide: { width: dp(56) * 5 + dp(4) * 4 },
    keyText: {
      color: set.textPrimary,
      fontFamily: setFontFor("PlusJakartaSans", "500"),
      fontSize: dp(16),
    },
    hints: { marginTop: "auto" },
  });
}
