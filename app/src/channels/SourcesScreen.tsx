// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Sources page (Fire `SourceTabs` and `SourceList`): a tab of the library's collections, tags, genres or
// a title search, each row ticked while the channel draws from it. Done and Back return with what is ticked.

import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import type { DraftSource } from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import {
  sameSource,
  SOURCE_TABS,
  sourceRows,
  toggled,
  type ChannelLibrary,
  type SourceTab,
} from "./channelSources";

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
      {tab === "title" ? (
        <SetupField
          label="Search"
          hint="Type part of a name (2 to 64 characters)"
          value={search}
          onChangeText={setSearch}
        />
      ) : null}
      {rows.length === 0 && tab !== "title" ? (
        <Text style={styles.text}>Nothing in your libraries to list here</Text>
      ) : null}
      <FlashList
        style={styles.list}
        data={rows}
        // The ticks are not in the rows.
        extraData={sources}
        keyExtractor={(row) => `${row.source.kind}:${row.source.key}`}
        renderItem={({ item }) => (
          <SetupButton
            logAs="source"
            label={
              sources.some((s) => sameSource(s, item.source))
                ? `✓ ${item.text}`
                : item.text
            }
            onPress={() => props.onChange(toggled(sources, item.source))}
          />
        )}
      />
    </View>
  );
}

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    page: { flex: 1, rowGap: 16 },
    tabs: { flexDirection: "row", flexWrap: "wrap", columnGap: 16 },
    list: { flex: 1 },
    text: { color: c.textPrimary, fontSize: 32 },
  });
