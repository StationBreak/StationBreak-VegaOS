import React from "react";
import { View } from "react-native";
import { Text } from "../layout/Text";
import { setFontFor } from "../layout/setType";
import { CELL_INSET, TITLE_FONT } from "./guideCells";
import type { GuideCell } from "./guideModel";
import { useGuidePalette } from "./guidePalette";
import { runLabelBox, type CellRun, type GridView } from "./shortRuns";
import { runCount } from "./useRowRuns";

// A run's one label (Fire `RunLabelView`): its title, cut if it must, then the count, never cut, in the secondary colour. Drawing only: a
// screen reader hears each cell's own label.
export function RunLabel(props: {
  run: CellRun;
  need: number;
  cells: readonly GuideCell[];
  focusedIndex: number | null;
  view: GridView & { readonly viewportStartMs: number };
  height: number;
}) {
  const palette = useGuidePalette();
  const { run, need, cells, focusedIndex, view, height } = props;
  const box = runLabelBox(run, cells, focusedIndex, view);
  if (box === null || box.width < need) return null;
  const style = {
    fontSize: view.s(TITLE_FONT),
    lineHeight: view.s(TITLE_FONT),
    fontFamily: setFontFor("PlusJakartaSans", "500"),
  };
  return (
    <View
      testID="guide-run-label"
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        position: "absolute",
        top: view.s(CELL_INSET),
        left: box.left,
        width: box.width,
        height,
        flexDirection: "row",
        alignItems: "center",
      }}
    >
      <Text
        numberOfLines={1}
        style={[style, { flexShrink: 1, color: palette.text }]}
      >
        {run.title}
      </Text>
      <Text
        numberOfLines={1}
        style={[style, { flexShrink: 0, color: palette.dim }]}
      >
        {runCount(run)}
      </Text>
    </View>
  );
}
