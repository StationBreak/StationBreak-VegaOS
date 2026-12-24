// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The rows that say how a channel plays (Fire `PlayStep`): the order, the two in-a-row caps where the order has
// them, and the family rows. OK turns each value, round past the last.

import React from "react";
import {
  DEFAULT_FILM_CAP,
  DEFAULT_SERIES_CAP,
  shownFilmCap,
  shownSeriesCap,
  showsCaps,
  type ChannelDraft,
  type PlayOrder,
} from "@stationbreak/core";
import { SetupButton } from "../setup/SetupFrame";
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
  return (
    <>
      <SetupButton
        label={`Play order: ${orderName(draft)}`}
        preferred={props.preferred}
        onPress={() =>
          // A kept order turns from Shuffle, as Fire's.
          onChange({ order: NEXT_ORDER[draft.order ?? "shuffle"] })
        }
      />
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
