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
import { SetupButton } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";
import { ORDER_NAMES } from "./channelSheetText";
import { FamilyRows, type NumbersOf } from "./FamilyRows";

const NEXT_ORDER: Record<PlayOrder, PlayOrder> = {
  shuffle: "rotation",
  rotation: "inOrder",
  inOrder: "shuffle",
};

// Caps run 1 to 10 and round again (core `shownCap`). A turn gives both a value (Fire `capsTurned`): one without the
// other cannot be saved. From "No limit" it gives both their defaults.
function capsTurned(
  draft: ChannelDraft,
  knob: "seriesCap" | "filmCap",
): Partial<ChannelDraft> {
  const shown = shownSeriesCap(draft);
  const both = {
    seriesCap: draft.seriesCap ?? DEFAULT_SERIES_CAP,
    filmCap: draft.filmCap ?? DEFAULT_FILM_CAP,
  };
  return shown === null
    ? { seriesCap: DEFAULT_SERIES_CAP, filmCap: DEFAULT_FILM_CAP }
    : { ...both, [knob]: (both[knob] % 10) + 1 };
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
  readonly asking: boolean;
  readonly onAsk: (asking: boolean) => void;
}): React.JSX.Element {
  const { draft, onChange } = props;
  const styles = useScaledStyles(stylesFor);
  const hint = orderHint(draft);
  return (
    <>
      <SetupButton
        label={`Play order: ${orderName(draft)}`}
        preferred={props.preferred}
        hint={hint}
        onPress={() =>
          // A kept order turns from Shuffle, as Fire's.
          onChange({ order: NEXT_ORDER[draft.order ?? "shuffle"] })
        }
      />
      {hint === undefined ? null : <Text style={styles.hint}>{hint}</Text>}
      {showsCaps(draft) ? (
        <>
          <SetupButton
            label={`Episodes in a row: ${shownSeriesCap(draft) ?? "No limit"}`}
            onPress={() => onChange(capsTurned(draft, "seriesCap"))}
          />
          <SetupButton
            label={`Films of a collection in a row: ${shownFilmCap(draft) ?? "No limit"}`}
            onPress={() => onChange(capsTurned(draft, "filmCap"))}
          />
        </>
      ) : null}
      <FamilyRows
        draft={draft}
        numbers={props.numbers}
        onChange={onChange}
        asking={props.asking}
        onAsk={props.onAsk}
      />
    </>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({ hint: { color: c.textSecondary, fontSize: dp(14) } });
