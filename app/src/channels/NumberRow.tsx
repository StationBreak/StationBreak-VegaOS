// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Number row (Fire `NameRowKind.Number`, `SheetRow.Number`): OK takes the next free number of the
// channel's band, round past the last; Left and Right step through them.

import React from "react";
import type { ChannelDraft } from "@stationbreak/core";
import { TurnRow } from "./TurnRow";

export function NumberRow(props: {
  readonly draft: ChannelDraft;
  /** The numbers the channel may take, lowest first. */
  readonly numbers: readonly number[];
  readonly onChange: (next: Partial<ChannelDraft>) => void;
}): React.JSX.Element {
  const { draft, numbers } = props;
  const set = (next: number | undefined) => {
    if (next !== undefined && next !== draft.number)
      props.onChange({ number: next, numberChosen: true });
  };
  return (
    <TurnRow
      label={`Number: ${draft.number ?? "None free"}`}
      onPress={() =>
        set(numbers.find((n) => n > (draft.number ?? 0)) ?? numbers[0])
      }
      onTurn={(by) => {
        // Stays at the band's ends; a number outside the band starts at its first (Fire `numbered`).
        const at = draft.number;
        if (at === null || at < numbers[0] || at > numbers[numbers.length - 1])
          set(numbers[0]);
        else
          set(
            by > 0
              ? numbers.find((n) => n > at)
              : [...numbers].reverse().find((n) => n < at),
          );
      }}
    />
  );
}
