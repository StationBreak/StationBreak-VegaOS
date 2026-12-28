// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Only include page (Fire `NarrowRowKind`): the library's genres first, then, under them, years, runtime,
// films or shows and rating limit. Done and Back return with what is set.

import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { DraftFilters, FamilyTier } from "@stationbreak/core";
import { SetupButton } from "../setup/SetupFrame";
import {
  sourceRows,
  unlistedRows,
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
import { TickList } from "./TickList";
import { TurnRow } from "./TurnRow";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";

const genre = (key: string) => ({ kind: "genre" as const, key, label: key });

export function NarrowScreen(props: {
  readonly library: ChannelLibrary;
  readonly filters: DraftFilters;
  readonly tier: FamilyTier | null;
  readonly onChange: (filters: DraftFilters) => void;
  readonly onDone: () => void;
}): React.JSX.Element {
  const { library, filters, tier, onChange } = props;
  const styles = useScaledStyles(stylesFor);
  // A genre the channel holds that the library no longer lists is listed first, so it can be unticked.
  const [held] = useState(filters.genres);
  const rows = useMemo(() => {
    const listed = sourceRows(library, "genre", "");
    return [...unlistedRows(held.map(genre), listed), ...listed];
  }, [library, held]);

  return (
    <View style={styles.page}>
      <View style={styles.genres}>
        <TickList
          rows={rows}
          ticked={filters.genres.map(genre)}
          onChange={(picked) =>
            onChange({ ...filters, genres: picked.map((s) => s.key) })
          }
          live={false}
          sayEmpty
        />
      </View>
      <View style={styles.values}>
        <TurnRow
          label={`Years: ${yearsText(filters)}`}
          preferred
          onPress={() => onChange(yearsTurned(filters))}
          onTurn={(by) => onChange(yearsTurned(filters, by))}
        />
        <TurnRow
          label={`Runtime in minutes: ${runtimeText(filters)}`}
          onPress={() => onChange(runtimeTurned(filters))}
          onTurn={(by) => onChange(runtimeTurned(filters, by))}
        />
        <TurnRow
          label={`Only: ${onlyText(filters)}`}
          onPress={() => onChange(onlyTurned(filters))}
          onTurn={(by) => onChange(onlyTurned(filters, by))}
        />
        <TurnRow
          label={`Rating limit: ${filters.maxRating ?? "Any"}`}
          onPress={() => onChange(ratingTurned(filters, tier))}
          onTurn={(by) => onChange(ratingTurned(filters, tier, by))}
        />
        <SetupButton label="Done" onPress={props.onDone} />
      </View>
    </View>
  );
}

const stylesFor = (_: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    // Left of the picture's hole, as the sheet is (Fire `BuilderSteps`).
    page: { flex: 1, width: "50%", rowGap: dp(8) },
    genres: { flex: 1 },
    values: { rowGap: dp(8) },
  });
