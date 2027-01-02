import React, { useState } from "react";
import { View } from "react-native";
import { Text } from "../layout/Text";
import { setFontFor } from "../layout/setType";
import { CELL_GAP, COMPACT_BELOW, TEXT_INSET, TITLE_FONT } from "./guideCells";
import type { GuideRow } from "./guideModel";
import { runCut, shortRuns, type CellRun, type GridView } from "./shortRuns";

export interface RowRun {
  readonly run: CellRun;
  /** The least width the label is drawn in: its count whole and some of its title (all of it, if shorter). */
  readonly need: number;
}

/** Fire's `guide_run_count`. */
export const runCount = (run: CellRun) => ` \u00B7 ${run.last - run.first + 1}`;

/**
 * The runs of each row in view. React Native has no text measurer, so a title or count not measured yet is laid out once, unseen, by
 * `measurer`, and its width kept for this font size (Fire's `TitleWidths`). Until then its cells are no run and write their own titles.
 */
export function useRowRuns(
  rows: readonly GuideRow[],
  view: GridView,
  twoLines: boolean,
  fontScale: number,
) {
  const fontSize = view.s(TITLE_FONT);
  const face = `${fontSize}x${fontScale}`;
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(new Map());
  const missing = new Set<string>();
  const widthOf = (text: string): number | null => {
    const width = widths.get(`${face}:${text}`);
    if (width === undefined) missing.add(text);
    return width ?? null;
  };
  // Fire's `MinLabelTitle`: the title room of the narrowest titled cell.
  const least =
    view.s(COMPACT_BELOW) - view.s(CELL_GAP) - 2 * view.s(TEXT_INSET);
  // Every count a row's stretches of one title could need is asked for beside the titles, so one measuring pass is enough.
  for (const row of rows) {
    for (const run of shortRuns(row.cells, () => true)) {
      for (let last = run.first + 1; last <= run.last; last++) {
        widthOf(runCount({ ...run, last }));
      }
    }
  }
  const out = rows.map((row) =>
    shortRuns(row.cells, (cell) =>
      // `title` is set: only a programme with one is asked about.
      runCut(cell, view, twoLines, widthOf(cell.title ?? "")),
    ).flatMap((run): RowRun[] => {
      const count = widthOf(runCount(run));
      const title = widthOf(run.title);
      return count === null || title === null
        ? []
        : [{ run, need: count + Math.min(title, least) }];
    }),
  );
  const measurer =
    missing.size === 0 ? null : (
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={{ position: "absolute", opacity: 0, width: 10000 }}
      >
        {[...missing].map((text) => (
          <Text
            key={`${face}:${text}`}
            testID="guide-run-measure"
            numberOfLines={1}
            style={{
              alignSelf: "flex-start",
              fontSize,
              fontFamily: setFontFor("PlusJakartaSans", "500"),
            }}
            onLayout={(e) => {
              const { width } = e.nativeEvent.layout;
              setWidths((old) => new Map(old).set(`${face}:${text}`, width));
            }}
          >
            {text}
          </Text>
        ))}
      </View>
    );
  return { rows: out, measurer };
}
