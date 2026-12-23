// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Only include page (Fire `NarrowRowKind`): years, runtime, films or shows, rating limit, then the
// library's genres. Done and Back return with what is set.

import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { FlashList } from "@shopify/flash-list";
import type { DraftFilters, FamilyTier } from "@stationbreak/core";
import { Text } from "../layout/Text";
import type { GuideColors } from "../layout/guideTheme";
import { useThemedStyles } from "../layout/useThemedStyles";
import { SetupButton } from "../setup/SetupFrame";
import {
  sameSource,
  sourceRows,
  toggled,
  type ChannelLibrary,
} from "./channelSources";
import {
  onlyText,
  onlyTurned,
  ratingTurned,
  runtimeText,
  runtimeTurned,
  yearsText,
  yearsTurned,
} from "./narrowChoices";

const genre = (key: string) => ({ kind: "genre" as const, key, label: key });

export function NarrowScreen(props: {
  readonly library: ChannelLibrary;
  readonly filters: DraftFilters;
  readonly tier: FamilyTier | null;
  readonly onChange: (filters: DraftFilters) => void;
  readonly onDone: () => void;
}): React.JSX.Element {
  const { library, filters, tier, onChange } = props;
  const styles = useThemedStyles(stylesFor);
  // A genre the channel holds that the library no longer lists is listed first, so it can be unticked.
  const [held] = useState(filters.genres);
  const rows = useMemo(() => {
    const listed = sourceRows(library, "genre", "");
    const gone = held.filter(
      (key) => !listed.some((row) => sameSource(row.source, genre(key))),
    );
    return [
      ...gone.map((key) => ({ source: genre(key), text: key })),
      ...listed,
    ];
  }, [library, held]);
  const ticked = filters.genres.map(genre);

  return (
    <View style={styles.page}>
      <View style={styles.values}>
        <SetupButton
          label={`Years: ${yearsText(filters)}`}
          preferred
          onPress={() => onChange(yearsTurned(filters))}
        />
        <SetupButton
          label={`Runtime in minutes: ${runtimeText(filters)}`}
          onPress={() => onChange(runtimeTurned(filters))}
        />
        <SetupButton
          label={`Only: ${onlyText(filters)}`}
          onPress={() => onChange(onlyTurned(filters))}
        />
        <SetupButton
          label={`Rating limit: ${filters.maxRating ?? "Any"}`}
          onPress={() => onChange(ratingTurned(filters, tier))}
        />
        <SetupButton label="Done" onPress={props.onDone} />
      </View>
      {rows.length === 0 ? (
        <Text style={styles.text}>Nothing in your libraries to list here</Text>
      ) : null}
      <FlashList
        style={styles.list}
        data={rows}
        // The ticks are not in the rows.
        extraData={filters.genres}
        keyExtractor={(row) => row.source.key}
        renderItem={({ item }) => (
          <SetupButton
            logAs="genre"
            label={
              ticked.some((s) => sameSource(s, item.source))
                ? `✓ ${item.text}`
                : item.text
            }
            onPress={() =>
              onChange({
                ...filters,
                genres: toggled(ticked, item.source).map((s) => s.key),
              })
            }
          />
        )}
      />
    </View>
  );
}

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    page: { flex: 1, rowGap: 16 },
    values: {
      flexDirection: "row",
      flexWrap: "wrap",
      columnGap: 16,
      rowGap: 16,
    },
    list: { flex: 1 },
    text: { color: c.textPrimary, fontSize: 32 },
  });
