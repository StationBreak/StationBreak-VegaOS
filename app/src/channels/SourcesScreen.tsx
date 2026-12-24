// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Sources page (Fire `SourceTabs` and `SourceList`): a tab of the library's collections, tags, genres or
// a title search, each row ticked while it is chosen, to draw from or to leave out. Done and Back return with what is
// ticked.

import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { DraftSource } from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import {
  SOURCE_TABS,
  sourceRows,
  type ChannelLibrary,
  type SourceTab,
} from "./channelSources";
import { TickList } from "./TickList";

export function SourcesScreen(props: {
  /** Says what a tick means: drawn from, or left out. */
  readonly heading: string;
  readonly library: ChannelLibrary;
  readonly sources: readonly DraftSource[];
  readonly onChange: (sources: readonly DraftSource[]) => void;
  readonly onDone: () => void;
}): React.JSX.Element {
  const styles = useThemedStyles(stylesFor);
  const [tab, setTab] = useState<SourceTab>("collection");
  const [search, setSearch] = useState("");
  const { library, sources } = props;
  // A source from a whole library has no tab; listed with the collections, so it can be unticked.
  const [libraries] = useState(() =>
    sources.filter((s) => s.kind === "library"),
  );
  const rows = useMemo(
    () => [
      ...(tab === "collection"
        ? libraries.map((source) => ({ source, text: source.label }))
        : []),
      ...sourceRows(library, tab, search),
    ],
    [library, tab, search, libraries],
  );

  return (
    <View style={styles.page}>
      <Text style={styles.text}>{props.heading}</Text>
      <View style={styles.columns}>
        {/* The tabs, one under another, beside the list (Fire `SourceTabs`). */}
        <View style={styles.tabs}>
          {SOURCE_TABS.map(([key, label]) => (
            <SetupButton
              key={key}
              label={label}
              emphasis={key === tab}
              preferred={key === "collection"}
              onPress={() => setTab(key)}
            />
          ))}
          <SetupButton label="Done" onPress={props.onDone} />
        </View>
        <View style={styles.entries}>
          {tab === "title" ? (
            <SetupField
              label="Search"
              hint="Type part of a name (2 to 64 characters)"
              value={search}
              onChangeText={setSearch}
            />
          ) : null}
          <TickList
            rows={rows}
            ticked={sources}
            onChange={props.onChange}
            sayEmpty={tab !== "title"}
          />
        </View>
      </View>
    </View>
  );
}

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    // Left of the picture's hole, as the sheet is (Fire `BuilderSteps`).
    page: { flex: 1, width: "50%", rowGap: 16 },
    columns: { flex: 1, flexDirection: "row", columnGap: 32 },
    // Fire's 168 dp.
    tabs: { width: 336, rowGap: 8 },
    entries: { flex: 1, rowGap: 16 },
    text: { color: c.textPrimary, fontSize: 32 },
  });
