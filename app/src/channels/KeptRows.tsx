// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The kept settings under the rows that say how a channel plays, and the row that replaces those the builder has a
// control for (Fire `KeptHeader`, `KeptLine`, `useBuildersSettings`). Nothing with nothing kept.

import React from "react";
import { StyleSheet } from "react-native";
import {
  DEFAULT_FILM_CAP,
  DEFAULT_SERIES_CAP,
  keepsReplaceable,
  type ChannelDraft,
} from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupButton } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";
import { keptFromText, keptShown, keptText } from "./keptSettings";

export function KeptRows(props: {
  readonly draft: ChannelDraft;
  /** The built-in channel a copy was made from. */
  readonly from?: string | null;
  readonly onChange: (next: Partial<ChannelDraft>) => void;
}): React.JSX.Element | null {
  const styles = useScaledStyles(stylesFor);
  const kept = keptShown(props.draft);
  if (kept.length === 0) return null;
  return (
    <>
      <Text style={styles.line}>{keptFromText(props.from)}</Text>
      {kept.map((item, at) => (
        <Text key={at} style={styles.line}>
          {keptText(item)}
        </Text>
      ))}
      {keepsReplaceable(props.draft) ? (
        <SetupButton
          label="Use the settings on this screen instead"
          onPress={() =>
            props.onChange({
              order: "shuffle",
              seriesCap: DEFAULT_SERIES_CAP,
              filmCap: DEFAULT_FILM_CAP,
            })
          }
        />
      ) : null}
    </>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({ line: { color: c.textSecondary, fontSize: dp(14) } });
