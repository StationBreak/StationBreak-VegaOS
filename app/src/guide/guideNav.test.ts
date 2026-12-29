import { backHint, okHint } from "../layout/keyHints";
import { buildGuideModel, SLOT_MS, type GuideCell } from "./guideModel";
import {
  DEFAULT_VIEWPORT_SPAN_MS,
  firstRowFor,
  rebuiltState,
  initialState,
  backLabelOf,
  reduce,
  menuHint,
  selectHint,
  selectOutcome,
  viewportStartFor,
  type GuideKey,
  type GuideNavContext,
  type GuideNavState,
} from "./guideNav";
import { BREAK_SPEC, dayOf, inputOf, MIN, T0, type Spec } from "./testFixtures";

const ROW1: Spec[] = [
  [0, 60, "a"],
  [60, 120, "b"],
  [120, 180, "c"],
  [180, 240, "d"],
  [240, 360, "e"],
];
const ROW2: Spec[] = [
  [0, 45, "f"],
  [45, 150, "g"],
  [150, 360, "h"],
];
const ROW3: Spec[] = [[-120, -60, "old"]]; // nothing in the window: a row with no cells
const ROW4: Spec[] = [
  [0, 30, null],
  [30, 90, "gone"],
  [90, 360, "i"],
];

const model = buildGuideModel(
  inputOf([dayOf(1, ROW1), dayOf(2, ROW2), dayOf(3, ROW3), dayOf(4, ROW4)]),
);
const ctx = (extra: Partial<GuideNavContext> = {}): GuideNavContext => ({
  nowMs: T0 + 10 * MIN,
  viewportSpanMs: DEFAULT_VIEWPORT_SPAN_MS,
  visibleRows: 2,
  currentChannel: 1,
  ...extra,
});

function press(state: GuideNavState, ...keys: GuideKey[]) {
  let s = state;
  let effect = null;
  for (const k of keys) {
    const r = reduce(model, s, k, ctx());
    s = r.state;
    effect = r.effect;
  }
  return { s, effect };
}
const at = (s: GuideNavState) => [s.focus?.row, s.focus?.cellIndex];

describe("initialState", () => {
  it("focuses the cell on air now on the playing channel, window start at the left, row at the top", () => {
    const s = initialState(model, ctx({ currentChannel: 2 }));
    expect(at(s)).toEqual([1, 0]); // 10 minutes in: f (0-45)
    expect(s.firstRow).toBe(1);
    expect(s.viewportStartMs).toBe(T0);
  });

  it("falls back to the first row with cells when the channel is unknown", () => {
    expect(at(initialState(model, ctx({ currentChannel: 99 })))).toEqual([
      0, 0,
    ]);
  });

  it("has no focus when no row has a cell", () => {
    const empty = buildGuideModel(inputOf([dayOf(1, ROW3)]));
    expect(initialState(empty, ctx()).focus).toBeNull();
    expect(
      reduce(empty, initialState(empty, ctx()), "down", ctx()).effect,
    ).toBeNull();
  });
});

describe("left / right", () => {
  const start = initialState(model, ctx());

  it("right steps cell by cell and stops at the last cell", () => {
    expect(at(press(start, "right").s)).toEqual([0, 1]);
    expect(at(press(start, "right", "right", "right", "right").s)).toEqual([
      0, 4,
    ]);
    const end = press(start, "right", "right", "right", "right", "right");
    expect(at(end.s)).toEqual([0, 4]);
    expect(end.effect).toBeNull();
  });

  it("left at the first cell goes to the channel column, where it does nothing more", () => {
    const col = press(start, "left").s;
    expect(col.onChannel).toBe(true);
    expect(press(col, "left").s).toEqual(col);
  });

  it("right from the channel column returns to the cell", () => {
    const s = press(start, "left", "right").s;
    expect(s.onChannel).toBe(false);
    expect(at(s)).toEqual([0, 0]);
  });

  it("scrolls the visible range in whole half hours only when the focus leaves it", () => {
    // Span 120 min: [0,120). Cell b (60-120) overlaps, so no scroll; cell c (120-180) does not.
    expect(press(start, "right").s.viewportStartMs).toBe(T0);
    const s = press(start, "right", "right").s;
    expect(s.viewportStartMs).toBe(T0 + 120 * MIN);
    expect((s.viewportStartMs - T0) % SLOT_MS).toBe(0);
    // Back left: the range follows to the slot that holds the cell's start.
    expect(press(s, "left").s.viewportStartMs).toBe(T0 + 60 * MIN);
    expect(press(s, "left", "left").s.viewportStartMs).toBe(T0 + 0);
  });
});

describe("up / down", () => {
  it("keep the time anchor across rows with different cell boundaries", () => {
    // Row 1 cell c (120-180); anchor 120. Row 2 holds 120 in g (45-150); row 4 holds it in i (90-360).
    const s0 = press(initialState(model, ctx()), "right", "right").s;
    expect(s0.focus?.anchorMs).toBe(T0 + 120 * MIN);
    const down = press(s0, "down").s;
    expect(at(down)).toEqual([1, 1]);
    // Row 3 has no cells and is skipped; row 4's cell holding 120 is i.
    const down2 = press(down, "down").s;
    expect(at(down2)).toEqual([3, 2]);
    // And the anchor survived: back up, row 1's cell holding 120 is c again.
    expect(at(press(down2, "up", "up").s)).toEqual([0, 2]);
  });

  it("do not move the anchor with the cell: moving between rows keeps the original time", () => {
    const s0 = press(initialState(model, ctx()), "right", "right", "down").s; // row 2, cell g (45-150)
    expect(s0.focus?.anchorMs).toBe(T0 + 120 * MIN);
    expect(at(press(s0, "up").s)).toEqual([0, 2]); // c, not b (g starts at 45, which b holds)
  });

  it("wrap at the ends of the rows", () => {
    const s0 = initialState(model, ctx());
    expect(at(press(s0, "up").s)).toEqual([3, 0]); // from row 1 up: wraps past row 3 (empty) to row 4
    const last = press(s0, "up").s;
    expect(at(press(last, "down").s)).toEqual([0, 0]);
  });

  it("skip rows with no cells and stay put when no other row has cells", () => {
    const only = buildGuideModel(inputOf([dayOf(1, ROW1), dayOf(3, ROW3)]));
    const s = initialState(only, ctx());
    expect(reduce(only, s, "down", ctx()).state).toEqual(s);
    expect(reduce(only, s, "up", ctx()).state).toEqual(s);
  });

  it("never anchor earlier than now", () => {
    // Focus the first cell of row 1 (anchor 0); now is 10 min in; row 2's cell holding 10 is f.
    const down = press(initialState(model, ctx()), "down").s;
    expect(down.focus?.anchorMs).toBe(T0 + 10 * MIN);
    expect(at(down)).toEqual([1, 0]);
  });

  it("scroll the rows one at a time and keep the focused row visible", () => {
    const s = initialState(model, ctx()); // visible rows 2
    expect(s.firstRow).toBe(0);
    expect(press(s, "down").s.firstRow).toBe(0); // row 2 still visible
    expect(press(s, "down", "down").s.firstRow).toBe(2); // row 4 (index 3) is the last of 4: first row 2
    expect(press(s, "up").s.firstRow).toBe(2); // wraps to the last row: last possible first row
  });

  it("stay on the channel column while moving between channels", () => {
    const col = press(initialState(model, ctx()), "left", "down").s;
    expect(col.onChannel).toBe(true);
    expect(at(col)).toEqual([1, 0]);
  });
});

describe("firstRowFor", () => {
  it("clamps and scrolls minimally", () => {
    expect(firstRowFor(0, 0, 5, 3)).toBe(0);
    expect(firstRowFor(7, 0, 5, 20)).toBe(3);
    expect(firstRowFor(1, 4, 5, 20)).toBe(1);
    expect(firstRowFor(19, 3, 5, 20)).toBe(15);
  });
});

describe("select", () => {
  const start = initialState(model, ctx());

  it("tunes a programme on air now", () => {
    expect(press(start, "select").effect).toEqual({
      type: "tune",
      channelNumber: 1,
    });
  });

  // Fire's `GuideViewModel.selectCell` (94c4c413, GuideViewModel.kt:546-555): a programme cell tunes its channel at any time (a later
  // one, one that has ended but is still on the grid); any other cell (slate, break, unavailable) tunes only while it is on air.
  it("tunes the channel of a later programme (OK Watch channel), and opens no info", () => {
    const later = press(start, "right").s;
    expect(model.rows[0].cells[1].kind).toBe("programme");
    const r = press(later, "select");
    expect(r.effect).toEqual({ type: "tune", channelNumber: 1 });
    expect(r.s.infoOpen).toBe(false);
  });

  it("tunes the channel of a programme that has ended but is still on the grid", () => {
    const later = { ...ctx(), nowMs: T0 + 70 * MIN };
    const ended = reduce(model, start, "select", later); // cell a (0-60) ended
    expect(ended.effect).toEqual({ type: "tune", channelNumber: 1 });
  });

  it("tunes a slate that is on air, and does nothing on an unavailable cell or a slate that is not", () => {
    const r4 = press(start, "up").s; // row 4 cell 0 is a slate, on air now
    expect(model.rows[3].cells[0].kind).toBe("slate");
    expect(press(r4, "select").effect).toEqual({
      type: "tune",
      channelNumber: 4,
    });
    const gone = press(r4, "right").s;
    expect(model.rows[3].cells[1].kind).toBe("unavailable");
    expect(press(gone, "select")).toEqual({ s: gone, effect: null });
    // The same slate once it is over: nothing.
    const later = { ...ctx(), nowMs: T0 + 40 * MIN };
    expect(reduce(model, r4, "select", later).effect).toBeNull();
  });

  it("tunes an unavailable cell that is on air", () => {
    const gone = press(start, "up", "right").s;
    const during = { ...ctx(), nowMs: T0 + 40 * MIN };
    expect(reduce(model, gone, "select", during).effect).toEqual({
      type: "tune",
      channelNumber: 4,
    });
  });

  it("tunes a break that is on air and does nothing on one that is not", () => {
    const withBreak = buildGuideModel(
      inputOf([
        dayOf(1, [
          [0, 30, "a"],
          [30, 60, BREAK_SPEC],
          [60, 360, "b"],
        ]),
      ]),
    );
    const focus = (cellIndex: number): GuideNavState => ({
      ...initialState(withBreak, ctx()),
      focus: {
        row: 0,
        cellIndex,
        anchorMs: withBreak.rows[0].cells[cellIndex].startMs,
      },
    });
    const during = { ...ctx(), nowMs: T0 + 40 * MIN };
    expect(withBreak.rows[0].cells[1].kind).toBe("break");
    expect(reduce(withBreak, focus(1), "select", during).effect).toEqual({
      type: "tune",
      channelNumber: 1,
    });
    expect(reduce(withBreak, focus(1), "select", ctx()).effect).toBeNull();
  });

  describe("with the switch off (selectLikeFire: false), the earlier behaviour", () => {
    const old = (state: GuideNavState, key: GuideKey) =>
      reduce(model, state, key, ctx({ selectLikeFire: false }));

    it("opens the info of a later programme without tuning, and nothing else moves", () => {
      const later = press(start, "right").s;
      const r = old(later, "select");
      expect(r.effect).toBeNull();
      expect(r.state.infoOpen).toBe(true);
      for (const k of ["up", "down", "left", "right", "select"] as const) {
        expect(old(r.state, k).state).toEqual(r.state);
        expect(old(r.state, k).effect).toBeNull();
      }
    });

    it("does nothing on a slate or a programme that has ended", () => {
      const r4 = press(start, "up").s;
      expect(old(r4, "select").effect).toBeNull();
      const ended = reduce(model, start, "select", {
        ...ctx({ selectLikeFire: false }),
        nowMs: T0 + 70 * MIN,
      });
      expect(ended.effect).toBeNull();
    });
  });

  it("opens About from the channel column, and does not tune", () => {
    expect(press(start, "down", "left", "select").effect).toEqual({
      type: "menu",
      item: "about",
    });
  });
});

describe("what OK does on a cell: one rule for the key and its hint", () => {
  const cell = (
    kind: GuideCell["kind"],
    startMs: number,
    endMs: number,
  ): GuideCell =>
    ({
      startMs,
      endMs,
      clippedStart: false,
      clippedEnd: false,
      kind,
      title: null,
      info: null,
      itemId: null,
    }) as GuideCell;
  const KINDS: GuideCell["kind"][] = [
    "programme",
    "slate",
    "break",
    "unavailable",
  ];
  const NOW = T0 + 30 * MIN;
  // The cell's time against now: on air, not begun, over.
  const TIMES = {
    onAir: [T0, T0 + 60 * MIN],
    future: [T0 + 40 * MIN, T0 + 90 * MIN],
    ended: [T0 - 60 * MIN, T0 + 10 * MIN],
  } as const;
  type When = keyof typeof TIMES;

  // [kind][when] for the Fire's rule (selectCell, GuideViewModel.kt:546-555) and for the earlier behaviour (the switch off).
  const FIRE = (kind: string, when: When) =>
    kind === "programme" || when === "onAir" ? "tune" : "none";
  const EARLIER = (kind: string, when: When) =>
    kind !== "programme"
      ? "none"
      : when === "onAir"
        ? "tune"
        : when === "future"
          ? "info"
          : "none";
  const HINT = {
    tune: (when: When) =>
      when === "onAir"
        ? [okHint("Watch"), backHint("Close")]
        : [okHint("Watch channel"), backHint("Close")],
    info: () => [okHint("Info"), backHint("Close")],
    none: () => [backHint("Close")],
  } as const;

  it.each(
    KINDS.flatMap((kind) =>
      (Object.keys(TIMES) as When[]).flatMap((when) =>
        [true, false].map((likeFire) => [kind, when, likeFire] as const),
      ),
    ),
  )(
    "%s %s, like the Fire %s: the outcome and the hint agree",
    (kind, when, likeFire) => {
      const c = cell(kind, TIMES[when][0], TIMES[when][1]);
      const expected = likeFire ? FIRE(kind, when) : EARLIER(kind, when);
      const outcome = selectOutcome(c, NOW, likeFire);
      expect(outcome).toBe(expected);
      expect(selectHint(c, NOW, likeFire)).toEqual(HINT[outcome](when));
    },
  );

  it("the reducer does what the outcome says, for every cell of the model, at three times, both ways", () => {
    for (const likeFire of [true, false]) {
      for (const nowMs of [T0 + 10 * MIN, T0 + 70 * MIN, T0 + 200 * MIN]) {
        for (let row = 0; row < model.rows.length; row++) {
          for (
            let cellIndex = 0;
            cellIndex < model.rows[row].cells.length;
            cellIndex++
          ) {
            const c = model.rows[row].cells[cellIndex];
            const state: GuideNavState = {
              ...initialState(model, ctx({ nowMs })),
              focus: { row, cellIndex, anchorMs: c.startMs },
              onChannel: false,
              infoOpen: false,
            };
            const r = reduce(
              model,
              state,
              "select",
              ctx({ nowMs, selectLikeFire: likeFire }),
            );
            const outcome = selectOutcome(c, nowMs, likeFire);
            expect(r.effect !== null).toBe(outcome === "tune");
            expect(r.state.infoOpen).toBe(outcome === "info");
          }
        }
      }
    }
  });
});

// What Back does, said on the hint line (the Fire's `backHintOf`, GuideHints.kt:14-28, and its strings: "Exit live TV", "To what's playing",
// "Open the menu", "Close the menu", "Back to programmes"), following the same ladder as `reduce`'s back case.
describe("backLabelOf: the hint says what Back will do", () => {
  const start = initialState(model, ctx());
  const label = (state: GuideNavState, c = ctx()) =>
    backLabelOf(model, state, c);

  it("on the playing cell Back opens the menu row", () => {
    expect(label(start)).toBe("Open the menu");
  });

  it("away from the playing cell Back goes to what is playing", () => {
    expect(label(press(start, "right").s)).toBe("To what's playing");
    expect(label(press(start, "down").s)).toBe("To what's playing");
  });

  it("with no playing cell Back opens the menu row (the ladder's next step)", () => {
    expect(label(start, ctx({ currentChannel: null }))).toBe("Open the menu");
  });

  it("on the channel column Back goes back to the programmes", () => {
    expect(label(press(start, "left").s)).toBe("Back to programmes");
  });

  it("in the menu row the Menu key opened Back closes it, and in the one Back opened Back leaves live TV", () => {
    expect(label(press(start, "menu").s)).toBe("Close the menu");
    expect(label(press(start, "back").s)).toBe("Exit live TV");
  });

  it("with the info open (the earlier select rule only) Back closes it", () => {
    expect(label({ ...start, infoOpen: true })).toBe("Close");
  });

  // The label and the key must agree: for every state, what the hint says matches what `reduce(state, "back")` does.
  describe("the label agrees with what Back does, for every state", () => {
    const playingCell = { row: 0, cellIndex: 0 };
    const states: Array<[string, GuideNavState, GuideNavContext]> = [
      ["the start (the playing cell)", start, ctx()],
      ["right of it", press(start, "right").s, ctx()],
      ["another row", press(start, "down").s, ctx()],
      ["the channel column", press(start, "left").s, ctx()],
      ["the menu row the Menu key opened", press(start, "menu").s, ctx()],
      ["the menu row Back opened", press(start, "back").s, ctx()],
      ["the info open", { ...start, infoOpen: true }, ctx()],
      ["no playing channel", start, ctx({ currentChannel: null })],
      [
        "a playing channel with no cell on the grid (a row with nothing in the window)",
        start,
        ctx({ currentChannel: 3 }),
      ],
      ["no focus at all", { ...start, focus: null }, ctx()],
    ];

    it.each(states)("%s", (_name, state, c) => {
      const said = backLabelOf(model, state, c);
      const r = reduce(model, state, "back", c);
      switch (said) {
        case "Exit live TV":
          expect(r.effect).toEqual({ type: "close" });
          break;
        case "Close the menu":
          expect(r.effect).toBeNull();
          expect(r.state.menu).toBeNull();
          break;
        case "Close":
          expect(r.effect).toBeNull();
          expect(r.state.infoOpen).toBe(false);
          break;
        case "Back to programmes":
          expect(r.effect).toBeNull();
          expect(r.state.onChannel).toBe(false);
          break;
        case "To what's playing":
          expect(r.effect).toBeNull();
          expect(r.state.focus?.row).toBe(playingCell.row);
          expect(r.state.focus?.cellIndex).toBe(playingCell.cellIndex);
          expect(r.state.menu).toBeNull();
          break;
        case "Open the menu":
          expect(r.effect).toBeNull();
          expect(r.state.menu).not.toBeNull();
          expect(r.state.menuByBack).toBe(true);
          break;
      }
    });

    it("covers every label (the table above reaches each branch)", () => {
      const seen = new Set(
        states.map(([, st, c]) => backLabelOf(model, st, c)),
      );
      expect([...seen].sort()).toEqual(
        [
          "Back to programmes",
          "Close",
          "Close the menu",
          "Exit live TV",
          "Open the menu",
          "To what's playing",
        ].sort(),
      );
    });
  });

  it("selectHint carries it after OK", () => {
    const c = model.rows[0].cells[0];
    expect(selectHint(c, T0 + 10 * MIN, true, "To what's playing")).toEqual([
      okHint("Watch"),
      backHint("To what's playing"),
      { key: "Menu", action: "Open the menu" },
    ]);
    expect(selectHint(c, T0 + 200 * MIN, true, "Open the menu")).toEqual([
      okHint("Watch channel"),
      backHint("Open the menu"),
    ]);
  });
});

describe("back ladder", () => {
  const start = initialState(model, ctx());

  it("closes info first, then returns to the playing cell, then the menu row on Exit, then closes", () => {
    const info = { ...press(start, "right").s, infoOpen: true };
    expect(info.infoOpen).toBe(true);
    const a = press(info, "back");
    expect(a.s.infoOpen).toBe(false);
    expect(at(a.s)).toEqual([0, 1]);
    expect(a.effect).toBeNull();
    const b = press(a.s, "back");
    expect(at(b.s)).toEqual([0, 0]);
    expect(b.s.viewportStartMs).toBe(T0);
    expect(b.effect).toBeNull();
    const c = press(b.s, "back");
    expect(c.s.menu).toBe(2);
    expect(c.effect).toBeNull();
    expect(press(c.s, "back").effect).toEqual({ type: "close" });
  });

  it("leaves the channel column before anything else", () => {
    const col = press(start, "right", "left", "left").s;
    expect(col.onChannel).toBe(true);
    const b = press(col, "back");
    expect(b.s.onChannel).toBe(false);
    expect(at(b.s)).toEqual([0, 0]);
    expect(b.effect).toBeNull();
  });

  it("goes to the playing cell from another channel's row with that row at the top", () => {
    const away = press(start, "down", "down").s;
    const back = press(away, "back").s;
    expect(at(back)).toEqual([0, 0]);
    expect(back.firstRow).toBe(0);
  });

  it("goes to the menu row at once when nothing is playing, or when focus is already on the playing cell", () => {
    const none = reduce(model, start, "back", ctx({ currentChannel: null }));
    expect(none.state.menu).toBe(2);
    expect(none.effect).toBeNull();
    const here = reduce(model, start, "back", ctx());
    expect(here.state.menu).toBe(2);
    expect(reduce(model, here.state, "back", ctx()).effect).toEqual({
      type: "close",
    });
  });

  it("goes to the menu row, then closes, from an empty guide", () => {
    const empty = buildGuideModel(inputOf([]));
    const first = reduce(empty, initialState(empty, ctx()), "back", ctx());
    expect(first.state.menu).toBe(2);
    expect(reduce(empty, first.state, "back", ctx()).effect).toEqual({
      type: "close",
    });
  });
});

describe("narrow station breaks (reference GuideBreakFocusTest)", () => {
  // Row 1: a, a one-minute break, b, a wide (30-minute) break, c. Row 2: a two-minute break opens the row, then d.
  // Row 3: e until 30, a narrow break [30, 31), then f.
  const breaks = buildGuideModel(
    inputOf([
      dayOf(1, [
        [0, 30, "a"],
        [30, 31, BREAK_SPEC],
        [31, 60, "b"],
        [60, 90, BREAK_SPEC],
        [90, 360, "c"],
      ]),
      dayOf(2, [
        [0, 2, BREAK_SPEC],
        [2, 360, "d"],
      ]),
      dayOf(3, [
        [0, 30, "e"],
        [30, 31, BREAK_SPEC],
        [31, 360, "f"],
      ]),
    ]),
  );
  const narrow = (extra: Partial<GuideNavContext> = {}): GuideNavContext =>
    ctx({ narrowBreakBelowMs: 5 * MIN, ...extra });
  const focusAt = (row: number, cellIndex: number): GuideNavState => ({
    focus: {
      row,
      cellIndex,
      anchorMs: breaks.rows[row].cells[cellIndex].startMs,
    },
    onChannel: false,
    infoOpen: false,
    viewportStartMs: breaks.startMs,
    firstRow: 0,
    menu: null,
    menuByBack: false,
  });
  const go = (state: GuideNavState, key: GuideKey, c = narrow()) =>
    reduce(breaks, state, key, c).state;

  it("Right and Left pass over a narrow break", () => {
    expect(go(focusAt(0, 0), "right").focus?.cellIndex).toBe(2);
    expect(go(focusAt(0, 2), "left").focus?.cellIndex).toBe(0);
  });

  it("a wide break is still a stop", () => {
    expect(go(focusAt(0, 2), "right").focus?.cellIndex).toBe(3);
  });

  it("with no threshold every break is a stop", () => {
    const every = ctx();
    expect(go(focusAt(0, 0), "right", every).focus?.cellIndex).toBe(1);
  });

  it("Left from the first stop after a narrow break that opens the row goes to the channel", () => {
    const moved = go(focusAt(1, 1), "left");
    expect(moved.onChannel).toBe(true);
    expect(moved.focus?.cellIndex).toBe(1);
  });

  it("Up or Down landing on a narrow break go on to the programme after it", () => {
    // From row 1's b, anchored at 30.5 minutes, Down lands in row 3's narrow break and goes on to f.
    const from: GuideNavState = {
      ...focusAt(0, 2),
      focus: { row: 0, cellIndex: 2, anchorMs: T0 + 30 * MIN + 30_000 },
    };
    const down = reduce(breaks, from, "down", narrow({ nowMs: T0 })).state;
    expect(down.focus?.row).toBe(1);
    // Row 2 at 30.5 minutes is d (a stop); from there Down again lands on row 3's narrow break, then f.
    const again = reduce(
      breaks,
      { ...down, focus: { ...down.focus!, anchorMs: T0 + 30 * MIN + 30_000 } },
      "down",
      narrow({ nowMs: T0 }),
    ).state;
    expect(again.focus?.row).toBe(2);
    expect(breaks.rows[2].cells[again.focus!.cellIndex].itemId).toBe("f");
  });
});

describe("the visible range follows the focus (reference GuideFocusTest)", () => {
  const focused = (row: number, cellIndex: number, anchorMin: number) => ({
    row,
    cellIndex,
    anchorMs: T0 + anchorMin * MIN,
  });
  const rangeAt = (
    m: typeof model,
    focus: ReturnType<typeof focused>,
    startMin: number,
  ) =>
    (viewportStartFor(
      m,
      focus,
      T0 + startMin * MIN,
      "down",
      DEFAULT_VIEWPORT_SPAN_MS,
    ) -
      m.startMs) /
    MIN;

  it("shows the anchor's time when the cell reached holds it", () => {
    const long = buildGuideModel(
      inputOf([
        dayOf(1, [
          [0, 40, "a"],
          [40, 440, "b"],
        ]),
        dayOf(2, [
          [0, 290, "c"],
          [290, 440, "d"],
        ]),
      ]),
    );
    // d holds the anchor at 340: it is revealed in whole half hours, not d's start.
    expect(rangeAt(long, focused(1, 1, 340), 0)).toBe(240);
  });

  it("goes back to a cell that ends before the range, not to the anchor", () => {
    const short = buildGuideModel(
      inputOf([dayOf(1, [[0, 440, "a"]]), dayOf(2, [[0, 40, "b"]])]),
    );
    // The fewest half hours back that show b's last moment.
    expect(rangeAt(short, focused(1, 0, 340), 270)).toBe(30);
  });

  it("keeps the focused cell in the range after any move", () => {
    const shapes = buildGuideModel(
      inputOf([
        dayOf(1, [
          [-30, 40, "a"],
          [40, 50, "b"],
          [50, 340, "c"],
        ]),
        dayOf(2, [
          [0, 15, "d"],
          [15, 90, "e"],
        ]),
        dayOf(3, [[0, 300, "f"]]),
        dayOf(4, [
          [0, 30, null],
          [30, 35, "g"],
          [35, 340, "h"],
        ]),
      ]),
    );
    const outside: string[] = [];
    let moves = 0;
    shapes.rows.forEach((r, row) =>
      r.cells.forEach((_, cellIndex) => {
        for (let anchor = 0; anchor <= 330; anchor += 15) {
          for (let start = 0; start <= 300; start += 30) {
            for (const key of ["up", "down", "left", "right"] as const) {
              const from: GuideNavState = {
                ...initialState(shapes, ctx({ nowMs: T0 })),
                focus: focused(row, cellIndex, anchor),
                viewportStartMs: T0 + start * MIN,
              };
              const to = reduce(shapes, from, key, ctx({ nowMs: T0 })).state;
              // A press that goes nowhere leaves the range as it was.
              if (to.focus?.row === row && to.focus.cellIndex === cellIndex) {
                continue;
              }
              moves++;
              const cell =
                shapes.rows[to.focus!.row].cells[to.focus!.cellIndex];
              const begins = to.viewportStartMs;
              if (
                cell.endMs <= begins ||
                cell.startMs >= begins + DEFAULT_VIEWPORT_SPAN_MS ||
                begins < shapes.startMs
              ) {
                outside.push(`${row}/${cellIndex} ${key} ${anchor} ${start}`);
              }
            }
          }
        }
      }),
    );
    expect(moves).toBeGreaterThan(1000);
    expect(outside).toEqual([]);
  });

  it("lands before a narrow break that ends the row", () => {
    const ending = buildGuideModel(
      inputOf([
        dayOf(1, [[0, 360, "a"]]),
        dayOf(2, [
          [0, 62, "b"],
          [62, 63, BREAK_SPEC],
        ]),
      ]),
    );
    const from: GuideNavState = {
      ...initialState(ending, ctx({ nowMs: T0 })),
      focus: focused(0, 0, 62.5),
    };
    const down = reduce(
      ending,
      from,
      "down",
      ctx({ nowMs: T0, narrowBreakBelowMs: 5 * MIN }),
    ).state;
    expect(down.focus?.row).toBe(1);
    expect(ending.rows[1].cells[down.focus!.cellIndex].itemId).toBe("b");
  });
});

describe("rebuiltState (a rebuilt model keeps the viewer where they are)", () => {
  const ctxNow = ctx();
  const moved = press(initialState(model, ctxNow), "down", "right").s;

  it("keeps the state when the rows are the same and the focus is still there", () => {
    const grown = buildGuideModel(
      inputOf([dayOf(1, ROW1), dayOf(2, ROW2), dayOf(3, ROW3), dayOf(4, ROW4)]),
    );
    expect(rebuiltState(model, moved, grown, ctxNow, ctxNow.nowMs)).toBe(moved);
  });

  const lineup = (...days: ReturnType<typeof dayOf>[]) =>
    buildGuideModel(inputOf(days));
  const channelAt = (s: GuideNavState, m: typeof model) =>
    m.rows[s.focus!.row].channelId;
  const inMenu = { ...moved, menu: 1, menuByBack: true };

  it("keeps the focus on its channel, and the menu, when a channel above goes", () => {
    const fewer = lineup(dayOf(2, ROW2), dayOf(3, ROW3), dayOf(4, ROW4));
    const result = rebuiltState(model, inMenu, fewer, ctxNow, ctxNow.nowMs);
    expect(result.focus?.row).toBe(inMenu.focus!.row - 1);
    expect(channelAt(result, fewer)).toBe(channelAt(inMenu, model));
    expect([result.menu, result.menuByBack]).toEqual([1, true]);
  });

  it("scrolls the rows to keep the focused channel in view, on the channel column", () => {
    const state = { ...moved, onChannel: true };
    const more = lineup(
      dayOf(5, ROW1),
      dayOf(6, ROW1),
      dayOf(1, ROW1),
      dayOf(2, ROW2),
      dayOf(3, ROW3),
      dayOf(4, ROW4),
    );
    const result = rebuiltState(model, state, more, ctxNow, ctxNow.nowMs);
    expect(channelAt(result, more)).toBe(channelAt(state, model));
    expect(result.onChannel).toBe(true);
    expect(result.firstRow).toBe(result.focus!.row - ctxNow.visibleRows + 1);
  });

  it("opens where the guide would when the focused channel goes, the menu kept", () => {
    const fewer = lineup(dayOf(1, ROW1), dayOf(3, ROW3));
    const result = rebuiltState(model, inMenu, fewer, ctxNow, ctxNow.nowMs);
    expect(result).toEqual({
      ...initialState(fewer, ctxNow),
      menu: 1,
      menuByBack: true,
    });
  });

  const at = (minutes: number) => T0 + minutes * MIN;
  const later = (minutes: number) =>
    buildGuideModel(
      inputOf(
        [dayOf(1, ROW1), dayOf(2, ROW2), dayOf(3, ROW3), dayOf(4, ROW4)],
        {
          nowMs: at(minutes),
        },
      ),
    );
  const onNow = () => initialState(model, ctxNow);
  const cellOf = (s: GuideNavState, m: typeof model) =>
    m.rows[s.focus!.row].cells[s.focus!.cellIndex];

  it("follows what is on now once the focused programme has ended", () => {
    const state = onNow();
    const ended = cellOf(state, model).endMs;
    const next = later((ended - T0) / MIN);
    const result = rebuiltState(
      model,
      state,
      next,
      ctx({ nowMs: ended }),
      ctxNow.nowMs,
    );
    expect(cellOf(result, next).startMs).toBe(ended);
    expect(result.viewportStartMs).toBe(next.startMs);
  });

  it("stays on a later programme when the window moves on", () => {
    const next = later(40);
    const result = rebuiltState(
      model,
      moved,
      next,
      ctx({ nowMs: at(40) }),
      ctxNow.nowMs,
    );
    expect(cellOf(result, next).startMs).toBe(cellOf(moved, model).startMs);
  });

  it("keeps a page the viewer scrolled to until the window passes it", () => {
    const state = press(onNow(), "right", "right", "right").s;
    const page = state.viewportStartMs;
    expect(page).toBeGreaterThan(T0 + SLOT_MS);
    const half = rebuiltState(
      model,
      state,
      later(30),
      ctx({ nowMs: at(30) }),
      ctxNow.nowMs,
    );
    expect(half.viewportStartMs).toBe(page);
    const minutes = (page - T0) / MIN + 30;
    const past = rebuiltState(
      model,
      state,
      later(minutes),
      ctx({ nowMs: at(minutes) }),
      ctxNow.nowMs,
    );
    expect(past.viewportStartMs).toBe(at(minutes));
  });

  it("opens afresh when the focus is no longer a cell of the new model", () => {
    const lost = {
      ...moved,
      focus: { ...(moved.focus as object), cellIndex: 99 },
    } as GuideNavState;
    const result = rebuiltState(model, lost, model, ctxNow, ctxNow.nowMs);
    expect(result).toEqual(initialState(model, ctxNow));
  });
});

describe("menuHint", () => {
  it("adds the Menu pair only where Back does not already open the menu or close", () => {
    expect(menuHint("Exit live TV")).toEqual([
      { key: "Menu", action: "Open the menu" },
    ]);
    expect(menuHint("To what's playing")).toEqual([
      { key: "Menu", action: "Open the menu" },
    ]);
    expect(menuHint("Back to programmes")).toEqual([
      { key: "Menu", action: "Open the menu" },
    ]);
    for (const b of ["Open the menu", "Close the menu", "Close"] as const)
      expect(menuHint(b)).toEqual([]);
  });
});
