import React from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  Text,
} from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { GUIDE_COLORS, withAlpha } from "../layout/guideTheme";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import { ScreenFitProvider } from "../layout/ScreenFitContext";
import type { ScreenFit } from "../layout/screenFit";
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
  channels = 1,
  fit: ScreenFit = "safe",
) {
  const days = Array.from({ length: channels }, (_, i) => {
    const base = dayOf(i + 1, items);
    return {
      ...base,
      channel: { ...base.channel, source: { kind: "custom" } },
    };
  }) as unknown as React.ComponentProps<typeof Guide>["days"];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <ScreenFitProvider fit={fit} setFit={jest.fn()}>
        <GuideThemeProvider theme={theme} setTheme={jest.fn()}>
          <Guide
            days={days}
            nowMs={DAY_START + now * MIN}
            describe={(id) => ITEMS[id] ?? null}
            onTune={jest.fn()}
            onClose={jest.fn()}
            dayEndMs={DAY_START + 1440 * MIN}
          />
        </GuideThemeProvider>
      </ScreenFitProvider>,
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

  it("is filled to the exact time on a card the page cuts on the left, out of sight", () => {
    const tree = mount(
      [
        [0, 100, "film"],
        [100, 130, "number"],
      ],
      10,
    );
    press("right");
    const card = cellOf(tree, "Film D").left as number;
    expect(card).toBeLessThan(0);
    // The card is 100 minutes less the 2 px gap and starts 1 px after its time.
    const [width, done] = widths(tree);
    expect(done).toBeCloseTo((10 * (width! + 2)) / 100 - 1);
    // Whatever is filled ends left of the time columns, where the row clips it.
    expect(card + done!).toBeLessThanOrEqual(0);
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
      const colours = (of: string) =>
        [of, `${of}-done`].map(
          (id) => styleOf(hosts(tree, id)[0]!).backgroundColor,
        );
      expect(colours("guide-cell-progress")).toEqual([
        c.progressTrack,
        c.focusFill,
      ]);
      expect(colours("guide-cell-focus-progress")).toEqual([
        withAlpha(c.focusText, 0.2),
        c.focusText,
      ]);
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
    // The focus fill lies over the card's own.
    expect(cellOf(tree, "Series A").backgroundColor).toBe(C.card);
    expect(styleOf(hosts(tree, "guide-cell-focus")[0]!)).toMatchObject({
      backgroundColor: C.focusFill,
      borderRadius: 4,
    });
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
    jest.useFakeTimers();
    const tree = mount([
      [-30, 30, "both"],
      [30, 105, "film"],
      [105, 180, "number"],
    ]);
    expect(hosts(tree, "guide-cell-earlier")).toHaveLength(0);
    press("right");
    press("right");
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(path(tree, "guide-cell-earlier").d).toBe("M22 33L12 43L22 53");
    expect(pads(tree)[0]).toBe(52);
    // The tip stays at the page's edge, not the card's.
    expect(
      styleOf(hosts(tree, "guide-cell-earlier")[0]!).left as number,
    ).toBeCloseTo(-(cellOf(tree, "Film D").left as number));
    jest.useRealTimers();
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

describe("the focus fade", () => {
  type Fade = {
    to: number;
    config: Animated.TimingAnimationConfig;
    end: () => void;
    stopped: boolean;
  };
  let fades: Fade[];
  let reduced = false;
  beforeEach(() => {
    fades = [];
    reduced = false;
    jest.spyOn(Animated, "timing").mockImplementation((_value, config) => {
      const fade: Fade = {
        to: config.toValue as number,
        config,
        end: () => undefined,
        stopped: false,
      };
      return {
        start: (done?: Animated.EndCallback) => {
          fade.end = () => done?.({ finished: true });
          // The panel's logo cross-fade has its own, shorter one.
          if (config.duration !== 120) {
            fades.push(fade);
          }
        },
        stop: () => {
          fade.stopped = true;
        },
        reset: () => undefined,
      };
    });
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockImplementation(() => Promise.resolve(reduced));
  });
  afterEach(() => jest.restoreAllMocks());

  const lit = (tree: ReactTestRenderer) => hosts(tree, "guide-cell-focus");
  const finish = () => act(() => fades.forEach((f) => !f.stopped && f.end()));
  const opacity = (tree: ReactTestRenderer) =>
    lit(tree).map((n) => Number(JSON.stringify(styleOf(n).opacity)));

  it("is there at once when the guide opens", () => {
    const tree = mount(ROW);
    expect(opacity(tree)).toEqual([1]);
  });

  it("fades out of one cell and into the next over 160 ms ease-out, on the native driver", () => {
    const tree = mount(ROW);
    fades = [];
    press("right");
    expect(lit(tree)).toHaveLength(2);
    // Only the cell left and the cell reached animate.
    expect(fades.map((f) => f.to).sort()).toEqual([0, 1]);
    for (const f of fades) {
      expect(f.config).toMatchObject({ duration: 160, useNativeDriver: true });
      expect(f.config.easing!(0.5)).toBeCloseTo(
        Easing.bezier(0, 0, 0.58, 1)(0.5),
      );
    }
    finish();
    expect(lit(tree)).toHaveLength(1);
  });

  it("keeps the chevron off the cell it left until the fill has gone", () => {
    const tree = mount([
      [0, 30, "both"],
      [30, 150, "film"],
    ]);
    press("right");
    finish();
    press("left");
    expect(hosts(tree, "guide-cell-later")).toHaveLength(0);
    finish();
    expect(hosts(tree, "guide-cell-later")).toHaveLength(1);
  });

  it("fades into a cell that paging has only just brought in, as Fire's composed row does", () => {
    const tree = mount([
      [0, 120, "film"],
      [120, 180, "number"],
    ]);
    fades = [];
    press("right");
    expect(fades.map((f) => f.to)).toContain(1);
    // The new cell starts clear of the fill.
    expect(opacity(tree)).toContain(0);
  });

  it("fills the cell of a row brought in by a scroll at once", () => {
    const tree = mount(ROW, 0, "dark", 12);
    const first = () =>
      tree.root.findAll((n) =>
        String(n.props.accessibilityLabel).startsWith("1 Channel"),
      ).length;
    let moves = 0;
    while (first() > 0 && moves < 12) {
      finish();
      fades = [];
      press("down");
      moves += 1;
      // The cell reached is the lower of the two: clear inside the rows on show.
      if (first() > 0) {
        expect(opacity(tree)[1]).toBe(0);
      }
    }
    expect(first()).toBe(0);
    expect(moves).toBeGreaterThan(1);
    expect(opacity(tree)[1]).toBe(1);
  });

  it("fades back in a cell the focus returns to mid-fade, and keeps its fill", () => {
    const tree = mount(ROW);
    fades = [];
    press("right");
    const interrupted = [...fades];
    press("left");
    expect(interrupted.every((f) => f.stopped)).toBe(true);
    expect(
      fades
        .slice(2)
        .map((f) => f.to)
        .sort(),
    ).toEqual([0, 1]);
    finish();
    expect(lit(tree)).toHaveLength(1);
    const selected = tree.root.findAll(
      (n) =>
        (n.type as unknown) === "View" && n.props["aria-selected"] === true,
    );
    expect(selected).toHaveLength(1);
    expect(selected[0]!.props.accessibilityLabel).toMatch(/^Series A/);
    expect(
      selected[0]!.findAll((n) => n.props.testID === "guide-cell-focus"),
    ).not.toHaveLength(0);
  });

  it("draws no fill on any cell while the menu is open", () => {
    const tree = mount(ROW);
    press("menu");
    finish();
    expect(lit(tree)).toHaveLength(0);
    expect(styleOf(cellText(tree, "Series A")!).color).toBe(C.textPrimary);
  });

  it("switches at once with reduced motion", async () => {
    reduced = true;
    const tree = mount(ROW);
    await act(async () => undefined);
    press("right");
    expect(opacity(tree)).toEqual([1]);
  });
});

describe("the guide sheets' edge line (Fire `Sheet.kt`: 1 dp `sheet.line`, on the side facing the screen)", () => {
  it.each(["dark", "light"] as const)("%s", (theme) => {
    const tree = mount([[0, 60, "film"]], 0, theme);
    const edges = (side: "Left" | "Right") =>
      tree.root
        .findAll((n) => (n.type as unknown) === "View")
        .map(styleOf)
        .filter((st) => st?.[`border${side}Width`] !== undefined)
        .map((st) => [st[`border${side}Width`], st[`border${side}Color`]]);
    const line = [[2, GUIDE_COLORS[theme].sheetEdge]];
    const press = (eventType: string) =>
      act(() => mockKeys?.({ eventType, eventKeyAction: 0 }));
    press("menu");
    expect(edges("Right")).toEqual(line);
    // The first entry is About: its sheet is on the right, the line on its left.
    press("select");
    expect(edges("Left")).toEqual(line);
  });
});

// Fire `sheetGround` (Sheet.kt): a right sheet's outer padding is the safe inset but never under its 16 dp gutter, and its ground is that
// plus 380 - 16 = 364 dp. (With no inset at all the old sizes were the same, so Edge, under the gutter, is the low case.)
describe("the About sheet's width", () => {
  it.each([
    ["safe", 96],
    ["edge", 32],
  ] as const)("%s", (fit, outer) => {
    const tree = mount([[0, 60, "film"]], 0, "dark", 1, fit);
    const press = (eventType: string) =>
      act(() => mockKeys?.({ eventType, eventKeyAction: 0 }));
    press("menu");
    press("select");
    const sheet = tree.root
      .findAll((n) => (n.type as unknown) === "View")
      .map(styleOf)
      .find((st) => st?.borderLeftWidth !== undefined)!;
    expect(sheet.width).toBe(728 + outer);
    expect(sheet.paddingRight).toBe(outer);
    expect(sheet.paddingLeft).toBe(32);
  });
});
