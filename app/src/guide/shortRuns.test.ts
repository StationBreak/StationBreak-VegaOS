import { cellBox } from "./guideCells";
import type { GuideCell, ProgramInfo } from "./guideModel";
import { runCut, runLabelBox, shortRuns } from "./shortRuns";

// Fire's ShortRunsTest (feature/guide, v1.0.0), in design pixels: 1560 wide for 120 minutes, 13 px a minute.
const MIN = 60_000;
const T = 1_794_427_200_000;
const at = (min: number) => T + min * MIN;
const s = (px: number) => px;
const SPAN = 120 * MIN;
const WIDTH = 1560;

const INFO: ProgramInfo = {
  title: "Short",
  seriesName: null,
  kind: "Movie",
  seasonNumber: null,
  episodeNumber: null,
  productionYear: null,
  runtimeMs: null,
};

function cell(
  from: number,
  to: number,
  title: string | null = "Short",
  extra: Partial<GuideCell> = {},
): GuideCell {
  return {
    startMs: at(from),
    endMs: at(to),
    clippedStart: false,
    clippedEnd: false,
    kind: "programme",
    title,
    info: INFO,
    itemId: "x",
    ...extra,
  };
}
const shorts = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => cell(from + i * 10, from + i * 10 + 10));
const spans = (cells: GuideCell[], cut = (_: GuideCell) => true) =>
  shortRuns(cells, cut).map((r) => [r.first, r.last, r.title]);

describe("shortRuns", () => {
  const slate = cell(20, 30, null, { kind: "slate", info: null });
  const brk = cell(20, 30, null, { kind: "break", info: null });
  const gone = cell(20, 30, null, { kind: "unavailable", info: null });
  test.each([
    ["one title back to back", shorts(0, 3), [[0, 2, "Short"]]],
    ["a single cell", shorts(0, 1), []],
    [
      "another title breaks it",
      [...shorts(0, 2), cell(20, 30, "Other"), ...shorts(30, 2)],
      [
        [0, 1, "Short"],
        [3, 4, "Short"],
      ],
    ],
    [
      "a gap in time breaks it",
      [...shorts(0, 2), ...shorts(25, 2)],
      [
        [0, 1, "Short"],
        [2, 3, "Short"],
      ],
    ],
    ["a slate never joins", [slate, { ...slate, startMs: at(30) }], []],
    ["a break never joins", [brk, { ...brk, startMs: at(30) }], []],
    ["a gone programme never joins", [gone, { ...gone, startMs: at(30) }], []],
    ["a blank title never joins", [cell(0, 10, " "), cell(10, 20, " ")], []],
  ])("%s", (_name, cells, expected) => {
    expect(spans(cells)).toEqual(expected);
  });

  it("holds only the cells whose title is cut, two or more of them", () => {
    const cells = [...shorts(0, 2), cell(20, 40), ...shorts(40, 1)];
    expect(spans(cells, (c) => c.endMs - c.startMs === 10 * MIN)).toEqual([
      [0, 1, "Short"],
    ]);
  });

  it("asks about cells beside one of the same title only", () => {
    const cut = jest.fn(() => true);
    shortRuns([cell(0, 10, "A"), ...shorts(10, 2), cell(30, 40, "B")], cut);
    expect(cut).toHaveBeenCalledTimes(2);
  });
});

describe("runCut", () => {
  const cut = (c: GuideCell, width: number | null, twoLines = true) =>
    runCut(
      c,
      { originMs: T, spanMs: SPAN, gridWidth: WIDTH, s },
      twoLines,
      width,
    );
  test.each([
    // 10 minutes: 130 px, drawn 128, less 24 px each side leaves 80.
    ["a title that fits", cell(0, 10), 80, true, false],
    ["a title a pixel too wide", cell(0, 10), 81, true, true],
    ["a compact cell, unmeasured", cell(0, 7), null, true, true],
    ["a title not measured yet", cell(0, 10), null, true, false],
    [
      "a cell from before the origin, too narrow from it",
      cell(-20, 7),
      null,
      true,
      true,
    ],
  ])("%s", (_name, c, width, twoLines, expected) => {
    expect(cut(c, width, twoLines)).toBe(expected);
  });

  it("keeps out an episode that has its second line to lose", () => {
    const episode = cell(0, 20, "Series", {
      info: { ...INFO, kind: "Episode", seasonNumber: 1, episodeNumber: 2 },
    });
    expect(cut(episode, 900)).toBe(false);
    // No room for two lines at a large font: there is no line to lose.
    expect(cut(episode, 900, false)).toBe(true);
  });
});

describe("runLabelBox", () => {
  const cells = shorts(60, 12);
  const [run] = shortRuns(cells, () => true);
  const box = (view: number, focused: number | null, list = cells) =>
    runLabelBox(shortRuns(list, () => true)[0], list, focused, {
      originMs: T,
      viewportStartMs: at(view),
      spanMs: SPAN,
      gridWidth: WIDTH,
      s,
    });
  // A drawn cell is inset 1 px from its time at each side.
  const END = WIDTH - 1;

  it("counts the whole run, not the part in view", () => {
    expect(run.last - run.first + 1).toBe(12);
  });

  test.each([
    ["spans the run in view", 60, null, 1 + 24, END - 24],
    ["is pinned to the viewport's left", 120, null, 1 + 24, 780 - 1 - 24],
    ["keeps clear of the left chevron", 122, null, 1 + 24 + 28, 754 - 1 - 24],
    [
      "steps past the focused cell to the wider side",
      60,
      2,
      390 - 1 + 24,
      END - 24,
    ],
    ["or stays before it", 60, 9, 1 + 24, 1170 + 1 - 24],
  ])("%s", (_name, view, focused, from, to) => {
    const b = box(view, focused);
    expect(b && [b.left, b.left + b.width]).toEqual([from, to]);
  });

  it("takes the side after the focused cell on a tie", () => {
    expect(box(60, 1, shorts(60, 3))?.left).toBe(260 - 1 + 24);
  });

  it("keeps room for a chevron the edge cell draws, not for a sliver", () => {
    // From 8 the cell from 120 has 8 minutes in view and draws the chevron; from 5, 5 minutes: compact, none.
    const right = (view: number) => {
      const b = box(view, null)!;
      const x = cellBox(at(60), at(180), at(view), SPAN, WIDTH, s);
      return x.left + x.width - (b.left + b.width);
    };
    expect(right(8)).toBe(28);
    expect(right(5)).toBe(24);
  });

  it("is nothing for a run out of view", () => {
    expect(box(300, null)).toBeNull();
  });
});
