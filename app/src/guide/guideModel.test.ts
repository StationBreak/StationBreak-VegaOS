import { customSource } from "@stationbreak/core/src/engine/lineup/lineup";
import type { ChannelRules } from "@stationbreak/core/src/rules/types";
import { buildGuideModel, floorToSlot, SLOT_MS } from "./guideModel";
import { dayOf, inputOf, MIN, T0, BREAK_SPEC } from "./testFixtures";

describe("buildGuideModel", () => {
  it("starts the window on the half hour holding now and spans at least 6 hours", () => {
    const m = buildGuideModel(inputOf([dayOf(1, [[0, 60, "a"]])]));
    expect(m.startMs).toBe(T0);
    expect(m.endMs - m.startMs).toBe(6 * 60 * MIN);
    expect(buildGuideModel(inputOf([], { hours: 2 })).endMs - T0).toBe(
      360 * MIN,
    );
    expect(buildGuideModel(inputOf([], { hours: 8 })).endMs - T0).toBe(
      480 * MIN,
    );
  });

  it("aligns an unaligned start to the half hour below it", () => {
    expect(floorToSlot(T0 + 29 * MIN)).toBe(T0);
    expect(floorToSlot(T0 + 30 * MIN)).toBe(T0 + SLOT_MS);
    const m = buildGuideModel(inputOf([], { startMs: T0 + 44 * MIN }));
    expect(m.startMs).toBe(T0 + 30 * MIN);
  });

  it("keeps a programme that began before the window whole and flags clippedStart", () => {
    const m = buildGuideModel(
      inputOf(
        [
          dayOf(1, [
            [-90, 20, "a"],
            [20, 60, "b"],
          ]),
        ],
        { startMs: T0 },
      ),
    );
    const [first, second] = m.rows[0].cells;
    expect(first).toMatchObject({
      startMs: T0 - 90 * MIN,
      endMs: T0 + 20 * MIN,
      clippedStart: true,
      clippedEnd: false,
    });
    expect(second.clippedStart).toBe(false);
  });

  it("flags clippedEnd on a programme running past the window and drops later ones", () => {
    const m = buildGuideModel(
      inputOf([
        dayOf(1, [
          [300, 330, "a"],
          [330, 420, "b"],
          [420, 480, "c"],
        ]),
      ]),
    );
    const cells = m.rows[0].cells;
    expect(cells.map((c) => [c.itemId, c.clippedEnd])).toEqual([
      ["a", false],
      ["b", true],
    ]);
  });

  it("drops blocks that end at or before the window start", () => {
    const m = buildGuideModel(
      inputOf([
        dayOf(1, [
          [-60, 0, "old"],
          [0, 30, "a"],
        ]),
      ]),
    );
    expect(m.rows[0].cells.map((c) => c.itemId)).toEqual(["a"]);
  });

  it("joins a programme that crosses the broadcast-day boundary into one cell", () => {
    // Today ends at +120 inside "y", which carries on into tomorrow's first block, 60 min into the media.
    const today = dayOf(1, [
      [0, 60, "x"],
      [60, 120, "y", 0],
    ]);
    const tomorrow = dayOf(1, [
      [120, 180, "y", 60],
      [180, 240, "z"],
    ]);
    const m = buildGuideModel(inputOf([today], { nextDays: [tomorrow] }));
    const got = m.rows[0].cells.map((c) => [
      c.itemId,
      (c.startMs - T0) / MIN,
      (c.endMs - T0) / MIN,
    ]);
    expect(got).toEqual([
      ["x", 0, 60],
      ["y", 60, 180],
      ["z", 180, 240],
    ]);
  });

  it("does not join a repeat that restarts the item, nor a block after a gap", () => {
    const today = dayOf(1, [
      [0, 60, "x"],
      [60, 120, "y"],
    ]);
    const tomorrow = dayOf(1, [
      [120, 180, "y", 0],
      [190, 240, "y", 120],
    ]);
    const m = buildGuideModel(inputOf([today], { nextDays: [tomorrow] }));
    expect(m.rows[0].cells).toHaveLength(4);
  });

  it("matches next days by channel id, not position", () => {
    const m = buildGuideModel(
      inputOf([dayOf(1, [[0, 60, "a"]]), dayOf(2, [[0, 60, "b"]])], {
        nextDays: [dayOf(2, [[60, 120, "c"]])],
      }),
    );
    expect(m.rows[0].cells).toHaveLength(1);
    expect(m.rows[1].cells.map((c) => c.itemId)).toEqual(["b", "c"]);
  });

  it("makes slates cells with no title and unknown items 'unavailable'", () => {
    const m = buildGuideModel(
      inputOf([
        dayOf(1, [
          [0, 30, null],
          [30, 60, "gone"],
          [60, 90, "a"],
        ]),
      ]),
    );
    const [slate, gone, prog] = m.rows[0].cells;
    expect(slate).toMatchObject({
      kind: "slate",
      title: null,
      itemId: null,
      info: null,
    });
    expect(gone).toMatchObject({
      kind: "unavailable",
      title: null,
      itemId: "gone",
    });
    expect(prog).toMatchObject({ kind: "programme", title: "Title a" });
  });

  it("makes a station break a 'break' cell with no title or item", () => {
    const m = buildGuideModel(
      inputOf([
        dayOf(1, [
          [0, 30, "a"],
          [30, 32, BREAK_SPEC],
          [32, 60, "b"],
        ]),
      ]),
    );
    const [, pause, next] = m.rows[0].cells;
    expect(pause).toMatchObject({
      kind: "break",
      title: null,
      itemId: null,
      info: null,
    });
    expect(next).toMatchObject({ kind: "programme", itemId: "b" });
    expect(pause).toMatchObject({
      upNextMs: T0 + 32 * MIN,
      upNextTitle: "Title b",
    });
  });

  it("points every break at the programme past the breaks that follow it", () => {
    const m = buildGuideModel(
      inputOf([
        dayOf(1, [
          [0, 30, "a"],
          [30, 31, BREAK_SPEC],
          [31, 33, BREAK_SPEC],
          [33, 60, "gone"],
          [60, 61, BREAK_SPEC],
          [61, 90, null],
        ]),
      ]),
    );
    const [a, one, two, gone, last] = m.rows[0].cells;
    expect(one).toMatchObject({ upNextMs: T0 + 33 * MIN, upNextTitle: null });
    expect(two).toMatchObject({ upNextMs: T0 + 33 * MIN, upNextTitle: null });
    expect(last).toMatchObject({ upNextMs: null, upNextTitle: null });
    expect(a.upNextMs).toBeUndefined();
    expect(gone.kind).toBe("unavailable");
  });

  it("titles an episode of a known series by the series name", () => {
    const m = buildGuideModel(inputOf([dayOf(1, [[0, 30, "ep1"]])]));
    expect(m.rows[0].cells[0].title).toBe("Series ep1");
    expect(m.rows[0].cells[0].info?.episodeNumber).toBe(2);
  });

  it("gives no row to a channel whose day is empty or that has no number", () => {
    const shelved = dayOf(3, [[0, 30, "a"]]);
    (shelved.channel as { defaultNumber: number | null }).defaultNumber = null;
    const m = buildGuideModel(
      inputOf([dayOf(1, [], "NoMatches"), shelved, dayOf(2, [[0, 30, "a"]])]),
    );
    expect(m.rows.map((r) => r.channelNumber)).toEqual([2]);
  });

  it("keeps a channel with a day but nothing in the window as a row with no cells", () => {
    const m = buildGuideModel(inputOf([dayOf(1, [[-120, -60, "a"]])]));
    expect(m.rows).toHaveLength(1);
    expect(m.rows[0].cells).toEqual([]);
  });
});

describe("a row's mark key", () => {
  it("is the recipe key of a starter or leftovers channel", () => {
    // The reference's GuideModelTest `aStarterRowCarriesItsMarkKey`.
    const m = buildGuideModel(
      inputOf([
        dayOf(5, [[0, 60, "a"]], null, {
          kind: "starter",
          recipeKey: "little-farm",
        }),
        dayOf(6, [[0, 60, "a"]], null, {
          kind: "leftovers",
          recipeKey: "kids-odds-and-ends",
        }),
      ]),
    );
    expect(m.rows.map((r) => r.markKey)).toEqual([
      "little-farm",
      "kids-odds-and-ends",
    ]);
  });

  it("is null for a custom channel", () => {
    // The reference's GuideModelTest `aCustomRowHasNoMarkKey`.
    const m = buildGuideModel(
      inputOf([
        dayOf(620, [[0, 60, "a"]], null, customSource({} as ChannelRules)),
      ]),
    );
    expect(m.rows[0].markKey).toBeNull();
  });

  it("is null, and does not throw, for a channel with no source", () => {
    const m = buildGuideModel(inputOf([dayOf(7, [[0, 60, "a"]])]));
    expect(m.rows[0].markKey).toBeNull();
  });
});
