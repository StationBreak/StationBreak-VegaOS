// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's list of the library's sources or genres (Fire `EntryLine`): each row marked as chosen or not, and one
// whose titles change by themselves (all but a single film) says so.

import React from "react";
import { StyleSheet } from "react-native";
import { FlashList } from "@shopify/flash-list";
import type { DraftSource } from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupButton } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import { sameSource, toggled, type sourceRows } from "./channelSources";

export function TickList(props: {
  readonly rows: ReturnType<typeof sourceRows>;
  readonly ticked: readonly DraftSource[];
  readonly onChange: (ticked: readonly DraftSource[]) => void;
  /** What the log calls a row: its label names library content. */
  readonly logAs: string;
  /** False where the rows are not sources, so none is marked as updating itself. */
  readonly live?: boolean;
  /** Says there is nothing to list when there are no rows. */
  readonly sayEmpty: boolean;
}): React.JSX.Element {
  const styles = useThemedStyles(stylesFor);
  const { rows, ticked } = props;
  return (
    <>
      {rows.length === 0 && props.sayEmpty ? (
        <Text style={styles.text}>Nothing here yet</Text>
      ) : null}
      <FlashList
        style={styles.list}
        data={rows}
        // The ticks are not in the rows.
        extraData={ticked}
        keyExtractor={(row) => `${row.source.kind}:${row.source.key}`}
        renderItem={({ item }) => (
          <SetupButton
            logAs={props.logAs}
            label={[
              ticked.some((s) => sameSource(s, item.source)) ? "✓" : "○",
              item.text,
              // Genres on the Only include page are a filter, not a source.
              ...(props.live === false || item.source.kind === "pick"
                ? []
                : ["· Updates itself"]),
            ].join(" ")}
            onPress={() => props.onChange(toggled(ticked, item.source))}
          />
        )}
      />
    </>
  );
}

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    list: { flex: 1 },
    text: { color: c.textPrimary, fontSize: 32 },
  });
