// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Number row (Fire `NameRowKind.Number`, `SheetRow.Number`): OK takes the next free number of the
// channel's band, round past the last.

import React from "react";
import type { ChannelDraft } from "@stationbreak/core";
import { SetupButton } from "../setup/SetupFrame";

export function NumberRow(props: {
  readonly draft: ChannelDraft;
  /** The numbers the channel may take, lowest first. */
  readonly numbers: readonly number[];
  readonly onChange: (next: Partial<ChannelDraft>) => void;
}): React.JSX.Element {
  const { draft, numbers } = props;
  return (
    <SetupButton
      label={`Number: ${draft.number ?? "None free"}`}
      onPress={() => {
        const next = numbers.find((n) => n > (draft.number ?? 0)) ?? numbers[0];
        if (next !== undefined && next !== draft.number)
          props.onChange({ number: next, numberChosen: true });
      }}
    />
  );
}
