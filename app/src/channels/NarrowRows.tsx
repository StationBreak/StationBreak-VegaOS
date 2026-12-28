// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The rows Only include opens at the head of the Sources page's list (Fire `NarrowRowKind`): a row for the library's
// genres, one at a time (Fire `genresText`), then years, runtime, films or shows, rating limit and Leave out.

import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { DraftFilters, FamilyTier } from "@stationbreak/core";
import { SetupButton } from "../setup/SetupFrame";
import {
  sourceRows,
  toggled,
  sameSource,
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
import { TurnRow } from "./TurnRow";
import type { GuideColors } from "../layout/guideTheme";
import { useScaledStyles } from "../layout/useScaledStyles";

const genre = (key: string) => ({ kind: "genre" as const, key, label: key });

export function NarrowRows(props: {
  readonly library: ChannelLibrary;
  readonly filters: DraftFilters;
  readonly tier: FamilyTier | null;
  readonly onChange: (filters: DraftFilters) => void;
  /** Whether the list's ticks say what the channel leaves out. */
  readonly leaving: boolean;
  readonly onLeaving: () => void;
}): React.JSX.Element {
  const { library, filters, tier, onChange } = props;
  const styles = useScaledStyles(stylesFor);
  // A genre the channel holds that the library no longer lists is listed first, so it can be unticked.
  const [held] = useState(filters.genres);
  const rows = useMemo(() => {
    const listed = sourceRows(library, "genre", "");
    return [...unlistedRows(held.map(genre), listed), ...listed];
  }, [library, held]);
  const [cursor, setCursor] = useState(0);
  // The library can be read again under the page, with fewer genres.
  const shown = Math.max(0, Math.min(cursor, rows.length - 1));
  const at = rows[shown];
  const ticked = filters.genres.map(genre);
  const genresText =
    at === undefined
      ? "Nothing here yet"
      : `${at.text} (${ticked.some((s) => sameSource(s, at.source)) ? "On" : "Off"})`;

  return (
    <View style={styles.rows}>
      <TurnRow
        label={`Genres: ${genresText}`}
        logAs="genres"
        onPress={() => {
          if (at !== undefined)
            onChange({
              ...filters,
              genres: toggled(ticked, at.source).map((source) => source.key),
            });
        }}
        onTurn={(by) =>
          setCursor(Math.max(0, Math.min(rows.length - 1, shown + by)))
        }
      />
      <TurnRow
        label={`Years: ${yearsText(filters)}`}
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
      <SetupButton
        label={`Leave out: ${props.leaving ? "On" : "Off"}`}
        onPress={props.onLeaving}
      />
    </View>
  );
}

const stylesFor = (_: GuideColors, dp: (n: number) => number) =>
  StyleSheet.create({
    rows: { rowGap: dp(8) },
  });
