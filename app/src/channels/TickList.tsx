// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's list of the library's sources or genres (Fire `EntryLine`): each row marked as chosen or not, and one
// whose titles change by themselves (all but a single film) says so.

import React from "react";
import { StyleSheet, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import type { DraftSource } from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupRow } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";
import { sameSource, toggled, type sourceRows } from "./channelSources";

const UPDATES = "Updates itself";

export function TickList(props: {
  readonly rows: ReturnType<typeof sourceRows>;
  readonly ticked: readonly DraftSource[];
  readonly onChange: (ticked: readonly DraftSource[]) => void;
  /** False where the rows are not sources, so none is marked as updating itself. */
  readonly live?: boolean;
  /** Says there is nothing to list when there are no rows. */
  readonly sayEmpty: boolean;
}): React.JSX.Element {
  const styles = useScaledStyles(stylesFor);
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
        renderItem={({ item }) => {
          const on = ticked.some((s) => sameSource(s, item.source));
          // Genres on the Only include page are a filter, not a source.
          const live = props.live !== false && item.source.kind !== "pick";
          return (
            // It carries the name and the tick itself, so the marks are not read out, and nothing of it is logged.
            <SetupRow
              role="checkbox"
              checked={on}
              label={live ? `${item.text}, ${UPDATES}` : item.text}
              hint="Select to tick or untick"
              onPress={() => props.onChange(toggled(ticked, item.source))}
            >
              <View style={styles.line}>
                <Text style={[styles.text, styles.mark]}>{on ? "✓" : "○"}</Text>
                {/* The marker is under the name: beside it, the narrow column broke names mid-word. */}
                <View style={styles.name}>
                  <Text style={styles.text}>{item.text}</Text>
                  {live ? <Text style={styles.marker}>{UPDATES}</Text> : null}
                </View>
              </View>
            </SetupRow>
          );
        }}
      />
    </>
  );
}

const stylesFor = (c: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    list: { flex: 1 },
    text: { color: c.textPrimary, fontSize: dp(16) },
    // `SetupRow` is itself a row: without the flex the name would shrink to nothing.
    line: { flex: 1, flexDirection: "row", columnGap: dp(8) },
    mark: { width: dp(20) },
    name: { flex: 1 },
    marker: { color: c.textSecondary, fontSize: dp(14) },
  });
