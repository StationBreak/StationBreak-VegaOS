import { buildGuideModel } from "./guideModel";
import { dayOf, inputOf, MIN, T0, type Spec } from "./testFixtures";

// Ported from the reference's GuidePlayingAiringTest (#556): after an edit the picture keeps the airing item while the
// day is laid out anew.
const held = (channel: number) => ({
  channelId: `ch-${channel}`,
  itemId: "kept",
  blockStartMs: T0 + 40 * MIN,
  blockEndMs: T0 + 100 * MIN,
});

const rows = (
  specs: readonly Spec[],
  nowMin: number,
  channel = 1,
  later: readonly Spec[] = [],
) =>
  buildGuideModel(
    inputOf([dayOf(1, specs), dayOf(2, specs)], {
      nowMs: T0 + nowMin * MIN,
      startMs: T0,
      held: held(channel),
      nextDays: later.length === 0 ? [] : [dayOf(1, later)],
    }),
  ).rows;

const cells = (...args: Parameters<typeof rows>) =>
  rows(...args)[0].cells.map((c) => [
    c.itemId,
    (c.startMs - T0) / MIN,
    (c.endMs - T0) / MIN,
  ]);

const DAY: readonly Spec[] = [
  [0, 50, "a"],
  [50, 70, "b"],
  [70, 90, "c"],
  [90, 150, "d"],
];

describe("a held programme", () => {
  it("is its channel's now cell, with the schedule trimmed around it", () => {
    expect(cells(DAY, 45)).toEqual([
      ["a", 0, 40],
      ["kept", 40, 100],
      ["d", 100, 150],
    ]);
  });

  it("leaves the other channels, and another channel's item, alone", () => {
    expect(rows(DAY, 45)[1].cells.map((c) => c.itemId)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
    expect(cells(DAY, 45, 3).map((c) => c[0])).toEqual(["a", "b", "c", "d"]);
  });

  it("is left out once it has ended", () => {
    expect(cells(DAY, 100).map((c) => c[0])).toEqual(["a", "b", "c", "d"]);
  });

  it("trims a slate after it", () => {
    expect(cells([[60, 120, null]], 45)).toEqual([
      ["kept", 40, 100],
      [null, 100, 120],
    ]);
  });

  it("lets a trimmed programme still join its continuation", () => {
    expect(cells([[90, 150, "d"]], 45, 1, [[150, 180, "d", 60]])).toEqual([
      ["kept", 40, 100],
      ["d", 100, 180],
    ]);
  });

  it("keeps a programme carried across the day boundary one cell when the schedule already has it", () => {
    expect(cells([[40, 100, "kept"]], 45, 1, [[100, 130, "kept", 60]])).toEqual(
      [["kept", 40, 130]],
    );
  });
});
