// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { programContent } from "../../model/schedule";
import type { SchedulerSettings } from "../../model/schedule";
import type { ScheduleItem } from "../../model/types";
import type { OrderingMode } from "../../rules/vocabulary";
import * as DayOracle from "../../testing/dayOracle";
import {
  MS_MINUTE,
  SCHEDULED_MODES,
  describeDay,
  episode,
  idOf,
  movie,
  noFilms,
  noKeeps,
  noWeights,
  testSettings,
} from "../../testing/schedulerSupport";
import { buildDay } from "../day";
import { build as buildEpochPool } from "../epochPool";
import { epochStart, isGridMark, seedN } from "../epochs";
import { shuffle } from "../orderings";

// Ported from OriginTest.kt. Where a day starts in its order (spec 08, Unit 3): `shuffle` at run 0; `chronological` and
// `randomInOrder` at the run of the continuous playout that contains `S`, found with the origin `-offsetMs` and slot
// lengths. Blocks that depend on the end-of-day fill are left out of the expected lists (`EndFillTest` covers the
// fill).

function settings(
  o: {
    mode?: OrderingMode;
    alignToGrid?: boolean;
    gridMinutes?: number;
    epochHours?: number;
    startMinuteOfDay?: number;
    utcOffsetMinutes?: number;
    blockLength?: number;
  } = {},
): SchedulerSettings {
  return testSettings({
    orderingMode: o.mode ?? "chronological",
    blockLength: o.blockLength ?? 1,
    alignToGrid: o.alignToGrid ?? true,
    gridMinutes: o.gridMinutes ?? 30,
    epochHours: o.epochHours ?? 1,
    utcOffsetMinutes: o.utcOffsetMinutes ?? 0,
    startMinuteOfDay: o.startMinuteOfDay ?? 30,
  });
}

const threePrograms = [movie("1", 20), movie("2", 40), movie("3", 30)];

function build(
  s: SchedulerSettings,
  items: readonly ScheduleItem[],
  n: bigint,
) {
  return buildDay(s, items, n, noFilms(), noWeights(), noKeeps());
}

describe("Origin", () => {
  // --- The largest j with Q[j] <= pos, with slot lengths when aligned ---------------------------------------------

  it("alignedSlotsGiveTheRunThatContainsS", () => {
    // Slots 30, 60, 30: Q = [0, 30, 90, 120]. Days start at minute 30 + 60n.
    const s = settings();
    const day0 = build(s, threePrograms, 0n); // S = 30, pos = 30, j = 1 (Q[1] = 30 <= 30)
    expect(day0.startRunIndex).toBe(1);
    expect(describeDay(day0)).toEqual(["30-70:2", "70-90:slate"]);
    // S = 90, pos = 90, j = 2 (Q[2] = 90 <= 90): an exact boundary
    const day1 = build(s, threePrograms, 1n);
    expect(day1.startRunIndex).toBe(2);
    expect(describeDay(day1).slice(0, 3)).toEqual([
      "90-120:3",
      "120-140:1",
      "140-150:slate",
    ]);
    const day2 = build(s, threePrograms, 2n); // S = 150, pos = 30, j = 1 again
    expect(day2.startRunIndex).toBe(1);
    expect(describeDay(day2)[0]).toBe("150-190:2");
  });

  it("theRunAfterTheLastIsRunZero", () => {
    // Day 1 above starts at run 2 (the last) and its next block is run 0.
    const day = build(settings(), threePrograms, 1n);
    expect(describeDay(day).slice(0, 2)).toEqual(["90-120:3", "120-140:1"]);
  });

  it("aDayBeforeTheEpochUsesFloorModulo", () => {
    // n = -1: S = -30, pos = floorMod(-30, 120) = 90, j = 2. Truncating division would give pos = -30.
    const day = build(settings(), threePrograms, -1n);
    expect(day.startRunIndex).toBe(2);
    expect(describeDay(day)).toEqual(["-30-0:3", "0-20:1", "20-30:slate"]);
  });

  it("withoutTheGridTheSlotIsTheRuntime", () => {
    // Runtimes 20, 40, 30: Q = [0, 20, 60, 90]. S = 30 gives j = 1; S = 90 gives pos = 0, j = 0.
    const s = settings({ alignToGrid: false });
    const day0 = build(s, threePrograms, 0n);
    expect(day0.startRunIndex).toBe(1);
    expect(describeDay(day0)[0]).toBe("30-70:2");
    const day1 = build(s, threePrograms, 1n);
    expect(day1.startRunIndex).toBe(0);
    expect(describeDay(day1)).toEqual(["90-110:1", "110-150:2"]);
  });

  it("runJStartsExactlyAtSWhateverTheLag", () => {
    // A 20-minute item in a 30-minute slot: the continuous playout is 5..29 minutes into slot 0 at S, but run 0
    // still starts at S exactly.
    const s = settings({ epochHours: 1, startMinuteOfDay: 0 });
    const items = [movie("1", 20), movie("2", 50)];
    for (let n = -4n; n <= 4n; n++) {
      const day = build(s, items, n);
      expect(day.blocks[0].startMs).toBe(epochStart(s, n));
      expect(day.blocks[0].content.kind).toBe("Program");
    }
  });

  it("runsLeftOutOfTheCycleDoNotCountInThePrefixSums", () => {
    // blockLength 2 over items 1..6: runs [1 2] = 40, [3 4] = 190 (longer than the 180-minute epoch: left out),
    // [5 6] = 80. Without the left-out run Q = [0, 40, 120]; with it, [0, 40, 230, 310].
    const items = [
      movie("1", 20),
      movie("2", 20),
      movie("3", 100),
      movie("4", 90),
      movie("5", 40),
      movie("6", 40),
    ];
    const s = settings({ alignToGrid: false, epochHours: 3, blockLength: 2 });
    const day1 = build(s, items, 1n); // S = 210, pos = 90, j = 1: run [5 6]
    expect(day1.cycleRunCount).toBe(2);
    expect(describeDay(day1).slice(0, 3)).toEqual([
      "210-250:5",
      "250-290:6",
      "290-310:1",
    ]);
    const day2 = build(s, items, 2n); // S = 390, pos = 30, j = 0: run [1 2]
    expect(describeDay(day2)[0]).toBe("390-410:1");
  });

  it("shuffleAlwaysStartsAtRunZeroOfTheDaysOwnOrder", () => {
    const s = settings({ mode: "shuffle", alignToGrid: false });
    const items = [
      movie("1", 20),
      movie("2", 40),
      movie("3", 30),
      movie("4", 10),
    ];
    for (let n = -2n; n <= 3n; n++) {
      const expectedFirst = shuffle(
        buildEpochPool(s, items, n),
        seedN(s.seed, n),
      )[0];
      const day = build(s, items, n);
      expect(day.startRunIndex).toBe(0);
      expect(day.blocks[0].content).toEqual(programContent(expectedFirst.id));
      expect(day.blocks[0].startMs).toBe(epochStart(s, n));
    }
  });

  it("randomInOrderStartsWhereItsContinuousPlayoutIs", () => {
    const items = [
      episode("a", "e", 1, 1, 20),
      episode("b", "e", 1, 2, 40),
      episode("c", "f", 1, 1, 30),
      movie("d", 50),
    ];
    const s = settings({
      mode: "randomInOrder",
      alignToGrid: true,
      epochHours: 2,
      startMinuteOfDay: 0,
    });
    for (let n = -3n; n <= 3n; n++) {
      const cycle = DayOracle.cycle(
        s,
        buildEpochPool(s, items, n),
        seedN(s.seed, n),
      );
      const expected = DayOracle.continuousRun(s, cycle, epochStart(s, n));
      const day = build(s, items, n);
      expect([`n = ${n}`, day.startRunIndex]).toEqual([`n = ${n}`, expected]);
      expect(day.blocks[0].content).toEqual(
        programContent(cycle[expected].items[0].id),
      );
    }
  });

  it("aDayThatStartsExactlyOnTheLastRunsBoundaryStartsAtTheLastRun", () => {
    // Unaligned runtimes 20, 25, 35: Q = [0, 20, 45, 80] minutes, C = 80. Nepal +345 on a 15-minute grid, 1 h
    // epochs from 00:45, so S + offset = 45 + 60n minutes on the channel's clock. For n = -4 that is -195 minutes,
    // a negative time, and floorMod(-195, 80) = 45 = Q[2] with j = B - 1 = 2. (Truncating remainder: -35.)
    const s = settings({
      alignToGrid: false,
      gridMinutes: 15,
      epochHours: 1,
      startMinuteOfDay: 45,
      utcOffsetMinutes: 345,
    });
    const items = [movie("1", 20), movie("2", 25), movie("3", 35)];
    const day = build(s, items, -4n);
    expect(day.startMs).toBe(-195n * MS_MINUTE - 345n * MS_MINUTE);
    expect(day.startRunIndex).toBe(2);
    expect(describeDay(day)).toEqual([
      "-540--505:3",
      "-505--485:1",
      "-485--480:slate",
    ]);
    // A day at n = 0 has pos 45 too.
    expect(build(s, items, 0n).startRunIndex).toBe(2);
  });

  // --- Nepal and India: every regular run starts on a grid mark ----------------------------------------------------

  const mixed = [
    movie("1", 22),
    movie("2", 41),
    movie("3", 55),
    movie("4", 8),
    movie("5", 29),
    movie("6", 63),
  ];

  function assertEveryRunStartsOnAGridMark(
    s: SchedulerSettings,
    items: readonly ScheduleItem[],
  ): void {
    for (const mode of SCHEDULED_MODES) {
      const m = { ...s, orderingMode: mode, seed: 77n };
      for (let n = -6n; n <= 6n; n++) {
        const day = build(m, items, n);
        const label = `${mode} n=${n} offset=${m.utcOffsetMinutes}`;
        expect([
          `S is a grid mark: ${label}`,
          isGridMark(m, day.startMs),
        ]).toEqual([`S is a grid mark: ${label}`, true]);
        expect([
          `the next S is a grid mark: ${label}`,
          isGridMark(m, day.endMs),
        ]).toEqual([`the next S is a grid mark: ${label}`, true]);
        for (const block of day.blocks) {
          if (block.content.kind === "Program") {
            const where = `program at ${block.startMs} off the grid: ${label}`;
            expect([where, isGridMark(m, block.startMs)]).toEqual([
              where,
              true,
            ]);
          }
        }
      }
    }
  }

  it("nepalOnA30MinuteGridStartsEveryRunOnAMark", () => {
    const nepal = settings({
      gridMinutes: 30,
      epochHours: 12,
      startMinuteOfDay: 18 * 60 + 30,
      utcOffsetMinutes: 345,
    });
    assertEveryRunStartsOnAGridMark(nepal, mixed);
  });

  it("indiaOnA60MinuteGridStartsEveryRunOnAMark", () => {
    const india = settings({
      gridMinutes: 60,
      epochHours: 12,
      startMinuteOfDay: 6 * 60,
      utcOffsetMinutes: 330,
    });
    assertEveryRunStartsOnAGridMark(india, mixed);
  });

  it("nepalWithRunsOfSeveralItemsStartsEveryRunOnAMark", () => {
    const nepal = settings({
      gridMinutes: 30,
      epochHours: 8,
      startMinuteOfDay: 18 * 60 + 30,
      utcOffsetMinutes: 345,
      blockLength: 3,
    });
    for (const mode of SCHEDULED_MODES) {
      const m = { ...nepal, orderingMode: mode };
      for (let n = -4n; n <= 4n; n++) {
        const day = build(m, mixed, n);
        // The first program after a slate, and the first block of the day, is the start of a run.
        const starts = day.blocks.filter(
          (b, i) =>
            b.content.kind === "Program" &&
            (i === 0 || day.blocks[i - 1].content.kind === "Slate"),
        );
        expect([
          `${mode} n=${n}`,
          starts.every((it) => isGridMark(m, it.startMs)),
        ]).toEqual([`${mode} n=${n}`, true]);
      }
    }
  });
});
