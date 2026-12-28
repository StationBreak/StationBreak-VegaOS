// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// A builder row holding a value (Fire `Knob`): OK goes to the next choice, and Left and Right turn it one step while it
// has the focus, which those keys then do not move.

import React, { useRef } from "react";
import {
  TVFocusGuideView,
  useTVEventHandler,
} from "@amazon-devices/react-native-kepler";
import { SetupButton } from "../setup/SetupFrame";
import { unlessOpening } from "../stan/openingGate";

export function TurnRow(props: {
  readonly label: string;
  readonly onPress: () => void;
  readonly onTurn: (by: -1 | 1) => void;
  readonly preferred?: boolean;
  readonly hint?: string;
  /** What the log calls the row when its label names library content. */
  readonly logAs?: string;
}): React.JSX.Element {
  const focused = useRef(false);
  useTVEventHandler(
    unlessOpening((event) => {
      // A press and a held key's repeats turn; the release does not.
      if (!focused.current || event.eventKeyAction === 1) return;
      if (event.eventType === "left") props.onTurn(-1);
      if (event.eventType === "right") props.onTurn(1);
    }),
  );
  return (
    <TVFocusGuideView trapFocusLeft trapFocusRight>
      <SetupButton
        label={props.label}
        preferred={props.preferred}
        hint={props.hint}
        logAs={props.logAs}
        onPress={props.onPress}
        onFocused={(now) => {
          focused.current = now;
        }}
      />
    </TVFocusGuideView>
  );
}
