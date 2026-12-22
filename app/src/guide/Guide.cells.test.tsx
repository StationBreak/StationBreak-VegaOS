import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { GUIDE_COLORS, withAlpha } from "../layout/guideTheme";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import type { GuideTheme } from "../layout/guideTheme";
import { CHANNEL_COLUMN_WIDTH } from "./ChannelTile";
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
function mount(
  items: readonly [number, number, string | null][],
  now = 0,
  theme: GuideTheme = "dark",
) {
  const base = dayOf(1, items);
  const days = [
    { ...base, channel: { ...base.channel, source: { kind: "custom" } } },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <GuideThemeProvider theme={theme} setTheme={jest.fn()}>
        <Guide
          days={days}
          nowMs={DAY_START + now * MIN}
          describe={(id) => ITEMS[id] ?? null}
          onTune={jest.fn()}
          onClose={jest.fn()}
          dayEndMs={DAY_START + 1440 * MIN}
        />
      </GuideThemeProvider>,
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

// The row's cells: the time columns, and on to the screen's edge (Fire's `bleed`).
const rowOf = (tree: ReactTestRenderer) => {
  let node = cellText(tree, "Film D")!.parent!;
  while (
    (node.type as unknown) !== "View" ||
    styleOf(node).overflow !== "hidden"
  ) {
    node = node.parent!;
  }
  return styleOf(node);
};
const bleed = (tree: ReactTestRenderer) =>
  styleOf(
    tree.root.find(
      (n) => (n.type as unknown) === "View" && n.props.testID === "guide-grid",
    ),
  ).paddingRight as number;
const gridWidth = (tree: ReactTestRenderer) =>
  (rowOf(tree).width as number) - bleed(tree);
const textInsets = (tree: ReactTestRenderer, s: string) => {
  const { left, width, paddingLeft, paddingRight } = cellOf(tree, s) as Record<
    string,
    number
  >;
  return [
    Math.round(left! + paddingLeft!),
    Math.round(gridWidth(tree) - (left! + width! - paddingRight!)),
  ];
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
      expect([cell.paddingLeft, cell.paddingRight]).toEqual([24, 24]);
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
    // 220 px of the grid (1920 less the safe area and the channel column) is between 12 and 13 of its 90 minutes.
    expect(cellText(mount([[0, 12, "narrow"]]), "S4 E5")).toBeUndefined();
    expect(cellText(mount([[0, 13, "narrow"]]), "Series E")).toBeDefined();
    expect(cellText(mount([[0, 13, "narrow"]]), "S4 E5")).toBeDefined();
  });

  it("goes by the cell's whole length, not what the page shows of it", () => {
    // 10 of the narrow cell's 45 minutes are on the page.
    const tree = mount([
      [0, 80, "film"],
      [80, 125, "narrow"],
    ]);
    expect(cellText(tree, "S4 E5")).toBeDefined();
  });

  it.each([1, 1.1, 1.3, 1.4])(
    "fits both lines, each as tall as its size, in the cell at font scale %s",
    (scale) => {
      mockFontScale = scale;
      const tree = mount(ROW);
      const lines = ["Series A", "S1 E2"].map((t) =>
        styleOf(cellText(tree, t)!),
      );
      for (const line of lines) expect(line.lineHeight).toBe(line.fontSize);
      const cell = cellOf(tree, "Series A");
      expect(
        lines.reduce((sum, l) => sum + (l.lineHeight as number) * scale, 0),
      ).toBeLessThanOrEqual(cell.height as number);
    },
  );

  it.each([1.5, 1.6])("is dropped at font scale %s", (scale) => {
    mockFontScale = scale;
    const tree = mount(ROW);
    expect(cellText(tree, "Series A")).toBeDefined();
    expect(cellText(tree, "S1 E2")).toBeUndefined();
  });
});

const hosts = (tree: ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => typeof n.type === "string" && n.props.testID === id);
const press = (eventType: string) =>
  act(() => mockKeys({ eventType, eventKeyAction: 0 }));

describe("the progress line of a cell on now", () => {
  it.each([0, 10, 29])(
    "is 1.5 dp along the bottom edge and ends under the now line, %s minutes in",
    (now) => {
      const tree = mount(ROW, now);
      const [track, ...rest] = hosts(tree, "guide-cell-progress");
      expect(rest).toHaveLength(0);
      const style = styleOf(track!);
      expect(style).toMatchObject({
        position: "absolute",
        height: 3,
        bottom: 0,
        left: 0,
      });
      // A wrapper the cell's outer size, with its corners, clips the line's square ends.
      const [clip] = hosts(tree, "guide-cell-progress-clip");
      const cell = cellOf(tree, "Series A");
      expect(styleOf(clip!)).toEqual({
        position: "absolute",
        left: 0,
        top: 0,
        width: cell.width,
        height: cell.height,
        borderRadius: cell.borderRadius,
        overflow: "hidden",
      });
      expect(cell.borderRadius).toBe(4);
      expect(
        clip!.findAll((n) => n.props.testID === "guide-cell-progress"),
      ).not.toHaveLength(0);
      // The grid is 90 minutes wide and the cell 30, less the 2 px gap.
      const perMinute = ((style.width as number) + 2) / 30;
      const [done] = hosts(tree, "guide-cell-progress-done");
      expect(styleOf(done!).width).toBeCloseTo(
        Math.max(0, now * perMinute - 1),
      );
      // The now line's tip is its 12 px triangle's middle; the first cell starts where the column ends.
      const nowLine = styleOf(hosts(tree, "guide-now")[0]!);
      expect(styleOf(done!).width).toBeCloseTo(
        // The card starts 1 px after its time.
        Math.max(0, (nowLine.left as number) + 6 - CHANNEL_COLUMN_WIDTH - 1),
      );
      // The wrapper clips, not the cell.
      expect(cellOf(tree, "Series A").overflow).toBeUndefined();
    },
  );

  const widths = (tree: ReactTestRenderer) =>
    ["guide-cell-progress", "guide-cell-progress-done"].map(
      (id) => styleOf(hosts(tree, id)[0]!).width as number,
    );

  it("stops at the drawn cell's end when now is in the gap after it", () => {
    const [track, done] = widths(mount(ROW, 29.99));
    expect(done).toBe(track);
  });

  it("is empty, never negative, when the page has moved past now", () => {
    const tree = mount(
      [
        [0, 100, "film"],
        [100, 130, "number"],
      ],
      10,
    );
    press("right");
    // Whatever is filled ends left of the time columns, where the row clips it.
    const card = cellOf(tree, "Film D").left as number;
    expect(card + widths(tree)[1]!).toBeLessThanOrEqual(0);
  });

  it("moves to the next cell with the clock and is not drawn on a plate", () => {
    const later = mount(ROW, 45);
    const [done] = hosts(later, "guide-cell-progress-done");
    const [track] = hosts(later, "guide-cell-progress");
    expect(hosts(later, "guide-cell-progress")).toHaveLength(1);
    expect(styleOf(done!).width).toBeCloseTo(
      ((styleOf(track!).width as number) + 2) / 2 - 1,
    );
    expect(
      hosts(
        mount([
          [0, 30, null],
          [30, 90, "film"],
        ]),
        "guide-cell-progress",
      ),
    ).toHaveLength(0);
  });

  it.each(["dark", "light"] as const)(
    "is the progress colours at rest and ink on the focus (%s)",
    (theme) => {
      const c = GUIDE_COLORS[theme];
      const tree = mount(ROW, 10, theme);
      const colours = () =>
        ["guide-cell-progress", "guide-cell-progress-done"].map(
          (id) => styleOf(hosts(tree, id)[0]!).backgroundColor,
        );
      expect(colours()).toEqual([withAlpha(c.focusText, 0.2), c.focusText]);
      press("right");
      expect(colours()).toEqual([c.progressTrack, c.focusFill]);
    },
  );

  it("has Fire's track colours", () => {
    expect(GUIDE_COLORS.dark.progressTrack).toBe("#3D3832");
    expect(GUIDE_COLORS.light.progressTrack).toBe("#D7D3CA");
  });
});

describe("a cell at rest", () => {
  it("is a fill alone, as is the focus: no outline on either", () => {
    const tree = mount(ROW);
    expect(cellOf(tree, "Series A").backgroundColor).toBe(C.focusFill);
    for (const title of ["Series A", "Series B"]) {
      const cell = cellOf(tree, title);
      expect(cell.borderWidth).toBeUndefined();
      expect(cell.borderColor).toBeUndefined();
    }
  });

  it("has a slate and a break in the programme's card fill", () => {
    const tree = mount(ROW);
    expect(cellOf(tree, "OFF THE AIR").backgroundColor).toBe(C.card);
    expect(cellOf(tree, "Series B").backgroundColor).toBe(C.card);
  });

  it("has 2 dp corners and is inset 0.5 dp on every side, so 1 dp parts two", () => {
    const tree = mount(ROW);
    const a = cellOf(tree, "Series A");
    const b = cellOf(tree, "Series B");
    expect(a).toMatchObject({ borderRadius: 4, top: 1, height: 86 });
    expect((b.left as number) - (a.left as number) - (a.width as number)).toBe(
      2,
    );
  });
});

describe("the chevrons of a cell running past the page", () => {
  const LONG: [number, number, string | null][] = [
    [0, 30, "both"],
    [30, 150, "film"],
  ];
  const path = (tree: ReactTestRenderer, id: string) =>
    hosts(tree, id)[0]!.findByType("Path" as never).props;
  // From the page's left edge to the text, and from the text to its right edge.
  const pads = (tree: ReactTestRenderer) => textInsets(tree, "Film D");

  it("is a 5 by 10 dp, 1.5 dp chevron 6 dp in from the edge, with 14 dp of room for it", () => {
    const tree = mount(LONG);
    expect(hosts(tree, "guide-cell-earlier")).toHaveLength(0);
    expect(path(tree, "guide-cell-later")).toMatchObject({
      stroke: C.textSecondary,
      strokeWidth: 3,
      fill: "none",
    });
    // 86 px tall, the tip 12 px from the viewport's edge, at the 34 px wide drawing's right.
    expect(path(tree, "guide-cell-later").d).toBe("M12 33L22 43L12 53");
    expect(styleOf(hosts(tree, "guide-cell-later")[0]!)).toMatchObject({
      position: "absolute",
      top: 0,
    });
    const card = cellOf(tree, "Film D");
    expect(
      styleOf(hosts(tree, "guide-cell-later")[0]!).right as number,
    ).toBeCloseTo(
      (card.left as number) + (card.width as number) - gridWidth(tree),
    );
    expect(pads(tree)[1]).toBe(28);
    expect(JSON.stringify(tree.toJSON())).not.toMatch(/[\u25c0\u25b6]/);
  });

  it("is not drawn on the focus, though the title keeps its room", () => {
    const tree = mount(LONG);
    press("right");
    expect(hosts(tree, "guide-cell-later")).toHaveLength(0);
    expect(pads(tree)[1]).toBe(28);
  });

  it("points back once the page has moved past the cell's start, not at the grid's", () => {
    const tree = mount([
      [-30, 30, "both"],
      [30, 105, "film"],
      [105, 180, "number"],
    ]);
    expect(hosts(tree, "guide-cell-earlier")).toHaveLength(0);
    press("right");
    press("right");
    expect(path(tree, "guide-cell-earlier").d).toBe("M22 33L12 43L22 53");
    expect(pads(tree)[0]).toBe(52);
    // The tip stays at the page's edge, not the card's.
    expect(
      styleOf(hosts(tree, "guide-cell-earlier")[0]!).left as number,
    ).toBeCloseTo(-(cellOf(tree, "Film D").left as number));
  });
});

describe("a cell the page cuts", () => {
  it("runs on to the screen's edge on the right, its text kept to the page", () => {
    const tree = mount([
      [0, 30, "both"],
      [30, 150, "film"],
    ]);
    expect(bleed(tree)).toBeGreaterThan(0);
    const card = cellOf(tree, "Film D");
    expect((card.left as number) + (card.width as number)).toBeGreaterThan(
      rowOf(tree).width as number,
    );
    expect(textInsets(tree, "Film D")[1]).toBe(28);
  });

  it("is clipped flush at the time columns' left edge, its text 12 dp from it", () => {
    // Two moves right put the focus past the film: the page has moved on, and the film draws its chevron.
    const tree = mount([
      [0, 30, "both"],
      [30, 105, "film"],
      [105, 180, "number"],
    ]);
    press("right");
    press("right");
    expect(cellOf(tree, "Film D").left as number).toBeLessThan(0);
    expect(textInsets(tree, "Film D")[0]).toBe(52);
  });

  it("keeps its rounded end at the grid's start, as Fire", () => {
    const tree = mount([
      [-30, 45, "film"],
      [45, 90, "number"],
    ]);
    expect(cellOf(tree, "Film D").left).toBe(1);
    expect(textInsets(tree, "Film D")[0]).toBe(25);
  });

  it("shows the next page's cell past the columns as a bare card", () => {
    const tree = mount([
      [0, 90, "film"],
      [90, 150, "number"],
    ]);
    const next = tree.root.find(
      (n) =>
        (n.type as unknown) === "View" &&
        String(n.props.accessibilityLabel).startsWith("Series B"),
    );
    expect(styleOf(next).left).toBeCloseTo(gridWidth(tree) + 1);
    expect(styleOf(next).paddingLeft).toBeUndefined();
    expect(styleOf(next).paddingRight).toBeUndefined();
    expect(cellText(tree, "Series B")).toBeUndefined();
  });
});
