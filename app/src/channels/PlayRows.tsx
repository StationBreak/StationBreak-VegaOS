// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The rows that say how a channel plays (Fire `PlayStep`): the order, the two in-a-row caps where the order has
// them, and the family rows. OK turns each value, round past the last.

import React from "react";
import { StyleSheet } from "react-native";
import {
  DEFAULT_FILM_CAP,
  DEFAULT_SERIES_CAP,
  shownFilmCap,
  shownSeriesCap,
  showsCaps,
  type ChannelDraft,
  type PlayOrder,
} from "@stationbreak/core";
import { Text } from "../layout/Text";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";
import { ORDER_NAMES } from "./channelSheetText";
import type { Question } from "./BuilderQuestion";
import { FamilyRows, type NumbersOf } from "./FamilyRows";
import { TurnRow } from "./TurnRow";

const ORDERS: readonly PlayOrder[] = ["shuffle", "rotation", "inOrder"];

// Caps run 1 to 10 (core `shownCap`): OK goes round, Left and Right stop at the ends. A turn gives both a value (Fire
// `capsTurned`): one without the other cannot be saved. From "No limit" OK and Right give both their defaults.
function capsTurned(
  draft: ChannelDraft,
  knob: "seriesCap" | "filmCap",
  by?: -1 | 1,
): Partial<ChannelDraft> {
  const shown = shownSeriesCap(draft);
  const both = {
    seriesCap: draft.seriesCap ?? DEFAULT_SERIES_CAP,
    filmCap: draft.filmCap ?? DEFAULT_FILM_CAP,
  };
  if (shown === null)
    return by === -1
      ? {}
      : { seriesCap: DEFAULT_SERIES_CAP, filmCap: DEFAULT_FILM_CAP };
  const next =
    by === undefined
      ? (both[knob] % 10) + 1
      : Math.min(10, Math.max(1, both[knob] + by));
  return { ...both, [knob]: next };
}

// Fire's `orderHint`: what each order does, under its row.
const ORDER_HINTS: Record<PlayOrder, string> = {
  shuffle:
    "Random order. No show plays more episodes in a row than its limit while others wait.",
  rotation: "Shows and collections take turns, each keeping its place.",
  inOrder: "One show start to finish, then the next, oldest first.",
};

// Fire says nothing of a kept order, which is no choice of the builder's.
const orderHint = (draft: ChannelDraft): string | undefined =>
  draft.order === null && draft.kept.some((item) => item.kind === "order")
    ? undefined
    : ORDER_HINTS[draft.order ?? "shuffle"];

const orderName = (draft: ChannelDraft): string => {
  if (draft.order !== null) return ORDER_NAMES[draft.order];
  const kept = draft.kept.find((item) => item.kind === "order");
  return ORDER_NAMES[kept?.kind === "order" ? kept.mode : "shuffle"];
};

export function PlayRows(props: {
  readonly draft: ChannelDraft;
  readonly onChange: (next: Partial<ChannelDraft>) => void;
  /** Whether the focus starts on the order row. */
  readonly preferred: boolean;
  readonly numbers: NumbersOf;
  /** `FamilyRows`' question, which the screen holds. */
  readonly onAsk: (question: Question) => void;
}): React.JSX.Element {
  const { draft, onChange } = props;
  const styles = useScaledStyles(stylesFor);
  const hint = orderHint(draft);
  const at = ORDERS.indexOf(draft.order ?? "shuffle");
  return (
    <>
      <TurnRow
        label={`Play order: ${orderName(draft)}`}
        preferred={props.preferred}
        hint={hint}
        // A kept order turns from Shuffle, as Fire's.
        onPress={() => onChange({ order: ORDERS[(at + 1) % ORDERS.length] })}
        onTurn={(by) =>
          onChange({
            order: ORDERS[Math.min(2, Math.max(0, at + by))],
          })
        }
      />
      {hint === undefined ? null : <Text style={styles.hint}>{hint}</Text>}
      {showsCaps(draft) ? (
        <>
          <TurnRow
            label={`Episodes in a row: ${shownSeriesCap(draft) ?? "No limit"}`}
            onPress={() => onChange(capsTurned(draft, "seriesCap"))}
            onTurn={(by) => onChange(capsTurned(draft, "seriesCap", by))}
          />
          <TurnRow
            label={`Films of a collection in a row: ${shownFilmCap(draft) ?? "No limit"}`}
            onPress={() => onChange(capsTurned(draft, "filmCap"))}
            onTurn={(by) => onChange(capsTurned(draft, "filmCap", by))}
          />
        </>
      ) : null}
      <FamilyRows
        draft={draft}
        numbers={props.numbers}
        onChange={onChange}
        onAsk={props.onAsk}
      />
    </>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({ hint: { color: c.textSecondary, fontSize: dp(14) } });
