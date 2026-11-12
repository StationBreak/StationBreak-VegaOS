// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { SchedulerSettings } from "../../model/schedule";
import type { ScheduleItem } from "../../model/types";
import type { OrderingMode } from "../../rules/vocabulary";
import * as DayOracle from "../../testing/dayOracle";
import { generateCase } from "../../testing/generatedCases";
import {
  describeDay,
  episode,
  movie,
  noFilms,
  noGroups,
  noKeeps,
  noWeights,
  testSettings,
} from "../../testing/schedulerSupport";
import { forAllCases } from "../../testing/seededGen";
import { buildDay } from "../day";
import { build as buildEpochPool } from "../epochPool";
import { seedN } from "../epochs";
import { shuffle } from "../orderings";
import { cycle as timelineCycle } from "../timeline";

// Ported from EndFillTest.kt. The planned end of each day (spec 08, Unit 3, Q2): when the next run would end after the
// next `S`, it is not started. Instead one pass over the cycle's items, from that run's first item, places each
// eligible item that fits. Cases are worked by hand on a 1-hour or 2-hour day that starts at minute 0.

function settings(
  mode: OrderingMode,
  o: {
    alignToGrid?: boolean;
    epochHours?: number;
    blockLength?: number;
    seed?: bigint;
  } = {},
): SchedulerSettings {
  return testSettings({
    orderingMode: mode,
    seed: o.seed ?? 1n,
    blockLength: o.blockLength ?? 1,
    alignToGrid: o.alignToGrid ?? false,
    epochHours: o.epochHours ?? 1,
    startMinuteOfDay: 0,
  });
}

function build(s: SchedulerSettings, items: readonly ScheduleItem[]) {
  return buildDay(s, items, 0n, noFilms(), noWeights(), noKeeps());
}

/** A seed for which `shuffle` puts `items` in the order `wanted` on day 0, so a hand-worked case can be written. */
function shuffleSeedFor(
  base: SchedulerSettings,
  items: readonly ScheduleItem[],
  wanted: string,
): SchedulerSettings {
  for (let candidate = 1n; candidate <= 200_000n; candidate++) {
    const trial = { ...base, seed: candidate };
    const order = shuffle(
      buildEpochPool(trial, items, 0n),
      seedN(trial.seed, 0n),
    );
    if (order.map((it) => it.id.charAt(0)).join("") === wanted) return trial;
  }
  throw new Error(`no seed gives the order ${wanted}`);
}

// A series with A3 too long for the gap and A4 short enough: the group rule.
const seriesA = [
  episode("1", "e", 1, 1, 20),
  episode("2", "e", 1, 2, 20),
  episode("3", "e", 1, 3, 30),
  episode("4", "e", 1, 4, 10),
];

const shortThenLong = [
  movie("1", 10),
  movie("2", 10),
  movie("3", 10),
  movie("4", 50),
];

describe("EndFill", () => {
  it("chronologicalDoesNotPlaceA4WhenA3DoesNotFit", () => {
    const built = build(settings("chronological"), seriesA);
    expect(describeDay(built)).toEqual(["0-20:1", "20-40:2", "40-60:slate"]);
    expect(built.regularRunCount).toBe(2);
  });

  it("randomInOrderDoesNotPlaceA4WhenA3DoesNotFit", () => {
    const built = build(settings("randomInOrder"), seriesA);
    expect(describeDay(built)).toEqual(["0-20:1", "20-40:2", "40-60:slate"]);
  });

  it("shuffleDoesPlaceA4BecauseItHasNoGroupRule", () => {
    const s = shuffleSeedFor(settings("shuffle"), seriesA, "1234");
    const built = build(s, seriesA);
    // X3 (30 min) does not fit at minute 40; X4 (10 min) does. The pass then wraps to X1 and X2, which do not fit.
    expect(describeDay(built)).toEqual([
      "0-20:1",
      "20-40:2",
      "40-50:4",
      "50-60:slate",
    ]);
  });

  it("chronologicalStopsAtTheCycleEndInsteadOfWrapping", () => {
    // M4 (50 min) does not fit at minute 30. M1 would fit again, but an earlier item is never replayed after a
    // later one.
    const built = build(settings("chronological"), shortThenLong);
    expect(describeDay(built)).toEqual([
      "0-10:1",
      "10-20:2",
      "20-30:3",
      "30-60:slate",
    ]);
  });

  it("shuffleWrapsAndFillsTheRestOfTheDay", () => {
    const s = shuffleSeedFor(settings("shuffle"), shortThenLong, "1234");
    const built = build(s, shortThenLong);
    expect(describeDay(built)).toEqual([
      "0-10:1",
      "10-20:2",
      "20-30:3",
      "30-40:1",
      "40-50:2",
      "50-60:3",
    ]);
  });

  it("theShufflePassVisitsAtMostNItems", () => {
    // N = 3. M3 (50 min) does not fit at minute 20; the pass visits M3, M1, M2 and stops. It does not go round
    // again.
    const items = [movie("1", 10), movie("2", 10), movie("3", 50)];
    const s = shuffleSeedFor(settings("shuffle"), items, "123");
    const built = build(s, items);
    expect(describeDay(built)).toEqual([
      "0-10:1",
      "10-20:2",
      "20-30:1",
      "30-40:2",
      "40-60:slate",
    ]);
  });

  it("placedItemsAreBlocksOfOneAndDoNotJoinRunGrouping", () => {
    // Runs of two: [1 2] = 40 min, [3 4] = 40 min, which does not fit at minute 40. M3 (30) does not fit, M4 (10)
    // does.
    const items = [
      movie("1", 20),
      movie("2", 20),
      movie("3", 30),
      movie("4", 10),
    ];
    const built = build(settings("chronological", { blockLength: 2 }), items);
    expect(describeDay(built)).toEqual([
      "0-20:1",
      "20-40:2",
      "40-50:4",
      "50-60:slate",
    ]);
    expect(built.regularRunCount).toBe(1);
  });

  it("theGridGapBeforeAPlacedItemIsASlate", () => {
    // 30-minute grid. M2 (80 min) would start at 60 and end at 140 > 120. M3 (20 min) fits at 60.
    const items = [movie("1", 50), movie("2", 80), movie("3", 20)];
    const s = settings("chronological", { alignToGrid: true, epochHours: 2 });
    const built = build(s, items);
    expect(describeDay(built)).toEqual([
      "0-50:1",
      "50-60:slate",
      "60-80:3",
      "80-120:slate",
    ]);
  });

  it("withoutTheGridARunStartsWhenThePreviousOneEnds", () => {
    // With alignToGrid false (what the app writes for its channels) there is no slate between runs, only the
    // closing one.
    const items = [movie("1", 7), movie("2", 30), movie("3", 20)];
    const built = build(
      settings("chronological", { alignToGrid: false }),
      items,
    );
    expect(describeDay(built)).toEqual([
      "0-7:1",
      "7-37:2",
      "37-57:3",
      "57-60:slate",
    ]);
  });

  it("withTheGridOnShortRunsAreStillPaddedToTheGridMarks", () => {
    const items = [movie("1", 7), movie("2", 30), movie("3", 20)];
    const built = build(
      settings("chronological", { alignToGrid: true }),
      items,
    );
    expect(describeDay(built)).toEqual(["0-7:1", "7-30:slate", "30-60:2"]);
  });

  it("runsLeftOutOfTheCycleAreNotVisitedByTheFill", () => {
    // Runs of two: [1 2] = 100 min; [3 4] = 125 min is longer than the 120-minute epoch, so it is left out and its
    // items (M4 is only 10 min) are not visited by the fill.
    const items = [
      movie("1", 50),
      movie("2", 50),
      movie("3", 115),
      movie("4", 10),
    ];
    const s = settings("chronological", { epochHours: 2, blockLength: 2 });
    const built = build(s, items);
    expect(describeDay(built)).toEqual(["0-50:1", "50-100:2", "100-120:slate"]);
  });

  it("aMoviesOnlyPoolLeavesALongSlate", () => {
    const items = [movie("1", 120), movie("2", 110)];
    const s = settings("chronological", { alignToGrid: true, epochHours: 3 });
    const built = build(s, items);
    expect(describeDay(built)).toEqual(["0-120:1", "120-180:slate"]);
  });

  it("nothingIsCutAndNothingRunsPastTheBoundary", () => {
    const s = settings("chronological", { alignToGrid: true, epochHours: 1 });
    const built = build(s, [movie("1", 45)]);
    expect(describeDay(built)).toEqual(["0-45:1", "45-60:slate"]);
    expect(built.blocks.every((it) => it.endMs <= built.endMs)).toBe(true);
  });

  // --- The single pass against "first fit, repeat" ----------------------------------------------------------------

  it("theSinglePassMatchesFirstFitRepeatOn1000GeneratedCases", () => {
    let placedByFill = 0;
    let placedByFillInOrderedModes = 0;
    forAllCases(
      "end fill against first fit, repeat",
      0xe4df111n,
      1000,
      (gen) => {
        const generated = generateCase(gen);
        const expected = DayOracle.blocks(
          generated.settings,
          generated.items,
          generated.n,
        );
        const actual = buildDay(
          generated.settings,
          generated.items,
          generated.n,
          noFilms(),
          noWeights(),
          noKeeps(),
        );
        expect(actual.blocks).toEqual(expected);

        const cycle = timelineCycle(
          generated.settings,
          buildEpochPool(generated.settings, generated.items, generated.n),
          seedN(generated.settings.seed, generated.n),
          noGroups(),
        );
        let regularItems = 0;
        for (let index = 0; index < actual.regularRunCount; index++) {
          regularItems +=
            cycle[(actual.startRunIndex + index) % cycle.length].items.length;
        }
        const filled =
          actual.blocks.filter((it) => it.content.kind === "Program").length -
          regularItems;
        if (filled > 0) placedByFill++;
        if (filled > 0 && generated.settings.orderingMode !== "shuffle") {
          placedByFillInOrderedModes++;
        }
      },
    );
    // The generator reaches the interesting branch in every mode family, so the comparison is not vacuous.
    expect(placedByFill).toBeGreaterThanOrEqual(20);
    expect(placedByFillInOrderedModes).toBeGreaterThanOrEqual(10);
  });
});
