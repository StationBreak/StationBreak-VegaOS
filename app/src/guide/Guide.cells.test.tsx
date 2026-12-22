import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { GUIDE_COLORS, withAlpha } from "../layout/guideTheme";
import { Guide } from "./Guide";
import type { ProgramInfo } from "./guideModel";

// The programme cells, as Fire's `GuideCellView` and `CellText` (ui/GuideCells.kt), at 1920 wide (2 px a dp). Synthetic days.

let mockKeys: (e: { eventType: string; eventKeyAction: number }) => void;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (h: typeof mockKeys) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);

let mockFontScale = 1;
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({
    width: 1920,
    height: 1080,
    scale: 1,
    fontScale: mockFontScale,
  }),
}));

afterEach(() => {
  mockFontScale = 1;
});

const info = (
  title: string,
  extra: Partial<ProgramInfo> = {},
): ProgramInfo => ({
  title,
  seriesName: null,
  kind: "Movie",
  seasonNumber: null,
  episodeNumber: null,
  productionYear: null,
  runtimeMs: null,
  ...extra,
});
const episode = (
  series: string,
  season: number | null,
  number: number | null,
) =>
  info("Pilot", {
    kind: "Episode",
    seriesName: series,
    seasonNumber: season,
    episodeNumber: number,
  });
const ITEMS: Record<string, ProgramInfo> = {
  both: episode("Series A", 1, 2),
  number: episode("Series B", null, 7),
  season: episode("Series C", 3, null),
  film: info("Film D", { seasonNumber: 1, episodeNumber: 2 }),
  narrow: episode("Series E", 4, 5),
};

// A 90 minute grid from DAY_START (a half hour).
function mount(items: readonly [number, number, string | null][]) {
  const base = dayOf(1, items);
  const days = [
    { ...base, channel: { ...base.channel, source: { kind: "custom" } } },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <Guide
        days={days}
        nowMs={DAY_START}
        describe={(id) => ITEMS[id] ?? null}
        onTune={jest.fn()}
        onClose={jest.fn()}
        dayEndMs={DAY_START + 1440 * MIN}
      />,
    );
  });
  return tree;
}

// The grid's own texts: the panel writes the focused title too, at its own size.
const styleOf = (t: { props: { style?: unknown } }) =>
  StyleSheet.flatten(t.props.style as never) as Record<string, unknown>;
const cellText = (tree: ReactTestRenderer, s: string) =>
  tree.root
    .findAllByType(Text)
    .find(
      (t) =>
        [t.props.children].flat().join("") === s &&
        [22, 26].includes(styleOf(t).fontSize as number),
    );
const cellOf = (tree: ReactTestRenderer, s: string) => {
  let node = cellText(tree, s)!.parent!;
  while ((node.type as unknown) !== "View") {
    node = node.parent!;
  }
  return styleOf(node);
};

const C = GUIDE_COLORS.dark;
const ROW: [number, number, string | null][] = [
  [0, 30, "both"],
  [30, 60, "number"],
  [60, 90, null],
];

describe("a cell's title", () => {
  it("is one 13 sp Medium line, cream at rest and ink on the focus, at one weight", () => {
    const tree = mount(ROW);
    for (const [title, color] of [
      ["Series A", C.focusText],
      ["Series B", C.textPrimary],
    ]) {
      const node = cellText(tree, title!)!;
      expect(node.props.numberOfLines).toBe(1);
      expect(styleOf(node)).toMatchObject({
        fontSize: 26,
        fontFamily: "Manrope-Medium",
        color,
      });
      expect(styleOf(node).fontStyle).toBeUndefined();
    }
  });

  it("is SemiBold secondary on a slate's plate", () => {
    expect(styleOf(cellText(mount(ROW), "OFF THE AIR")!)).toMatchObject({
      fontSize: 26,
      fontFamily: "Manrope-SemiBold",
      color: C.textSecondary,
    });
  });

  it("starts and ends 12 dp inside the cell, focused or not", () => {
    const tree = mount(ROW);
    for (const title of ["Series A", "Series B"]) {
      const cell = cellOf(tree, title);
      expect(
        (cell.paddingHorizontal as number) + (cell.borderWidth as number),
      ).toBe(24);
    }
  });
});

describe("an episode cell's second line", () => {
  it("is S1 E2 or E7 in 11 sp Regular, secondary at rest and faded ink on the focus", () => {
    const tree = mount(ROW);
    expect(styleOf(cellText(tree, "S1 E2")!)).toMatchObject({
      fontSize: 22,
      fontFamily: "Manrope-Regular",
      color: withAlpha(C.focusText, 0.9),
    });
    expect(styleOf(cellText(tree, "E7")!).color).toBe(C.textSecondary);
  });

  it("is not there for a film or an episode with a season only", () => {
    const tree = mount([
      [0, 45, "film"],
      [45, 90, "season"],
    ]);
    expect(cellText(tree, "S1 E2")).toBeUndefined();
    expect(cellText(tree, "S3")).toBeUndefined();
  });

  it("is dropped under 110 dp of cell and kept at it", () => {
    // 220 px of the grid (1920 less the safe area and the channel column) is between 13 and 14 of its 90 minutes.
    expect(cellText(mount([[0, 13, "narrow"]]), "S4 E5")).toBeUndefined();
    expect(cellText(mount([[0, 14, "narrow"]]), "Series E")).toBeDefined();
    expect(cellText(mount([[0, 14, "narrow"]]), "S4 E5")).toBeDefined();
  });

  it("goes by the cell's whole length, not what the page shows of it", () => {
    // 10 of the narrow cell's 45 minutes are on the page.
    const tree = mount([
      [0, 80, "film"],
      [80, 125, "narrow"],
    ]);
    expect(cellText(tree, "S4 E5")).toBeDefined();
  });

  it.each([1, 1.1])(
    "fits both lines, each as tall as its size, in the focused cell at font scale %s",
    (scale) => {
      mockFontScale = scale;
      const tree = mount(ROW);
      const lines = ["Series A", "S1 E2"].map((t) =>
        styleOf(cellText(tree, t)!),
      );
      for (const line of lines) expect(line.lineHeight).toBe(line.fontSize);
      const cell = cellOf(tree, "Series A");
      expect(cell.borderWidth).toBe(6);
      expect(
        lines.reduce((sum, l) => sum + (l.lineHeight as number) * scale, 0),
      ).toBeLessThanOrEqual(
        (cell.height as number) - 2 * (cell.borderWidth as number),
      );
    },
  );

  it.each([1.3, 1.6])("is dropped at font scale %s", (scale) => {
    mockFontScale = scale;
    const tree = mount(ROW);
    expect(cellText(tree, "Series A")).toBeDefined();
    expect(cellText(tree, "S1 E2")).toBeUndefined();
  });
});
