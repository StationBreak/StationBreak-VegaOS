// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { scheduleBlockLengthMs } from "../../model/schedule";
import { canonicalId, type ScheduleItem } from "../../model/types";
import {
  LONG_AGO,
  MS_DAY,
  MS_HOUR,
  describeDay,
  movie,
  noFilms,
  noKeeps,
  noWeights,
  testItem,
  testSettings,
} from "../../testing/schedulerSupport";
import { buildDay } from "../day";

// Ported from TimelineTest.kt. The regular layout of a day (spec 08, Unit 3), worked by hand. Every case uses
// chronological movies with no dates, which play in ascending ID order, and a day that starts at minute 0 (n = 0,
// start 00:00, offset 0). The continuous playout then starts at run 0, so these cases do not depend on the day's
// starting point (that is `OriginTest`).

function day(
  items: readonly ScheduleItem[],
  alignToGrid: boolean,
  gridMinutes = 30,
  epochHours = 3,
  blockLength = 1,
) {
  return buildDay(
    testSettings({
      orderingMode: "chronological",
      blockLength,
      alignToGrid,
      gridMinutes,
      epochHours,
      startMinuteOfDay: 0,
    }),
    items,
    0n,
    noFilms(),
    noWeights(),
    noKeeps(),
  );
}

describe("Timeline", () => {
  it("withoutTheGridRunsPlayBackToBackAndTheCycleRepeats", () => {
    const built = day([movie("1", 20), movie("2", 25), movie("3", 35)], false);
    expect(describeDay(built)).toEqual([
      "0-20:1",
      "20-45:2",
      "45-80:3",
      "80-100:1",
      "100-125:2",
      "125-160:3",
      "160-180:1",
    ]);
  });

  it("withTheGridEachRunStartsOnTheNextMarkWithASlateBefore", () => {
    const built = day([movie("1", 20), movie("2", 25), movie("3", 35)], true);
    expect(describeDay(built)).toEqual([
      "0-20:1",
      "20-30:slate",
      "30-55:2",
      "55-60:slate",
      "60-95:3",
      "95-120:slate",
      "120-140:1",
      "140-150:slate",
      "150-175:2",
      "175-180:slate",
    ]);
  });

  it("aGridOf15RoundsUpToTheNextQuarterHour", () => {
    const built = day([movie("1", 20)], true, 15, 2);
    expect(describeDay(built)).toEqual([
      "0-20:1",
      "20-30:slate",
      "30-50:1",
      "50-60:slate",
      "60-80:1",
      "80-90:slate",
      "90-110:1",
      "110-120:slate",
    ]);
  });

  it("aGridOf60RoundsUpToTheNextHour", () => {
    const built = day([movie("1", 20)], true, 60, 2);
    expect(describeDay(built)).toEqual([
      "0-20:1",
      "20-60:slate",
      "60-80:1",
      "80-120:slate",
    ]);
  });

  it("aRunOfSeveralItemsIsSeveralBlocksWithTheGapOnlyAfterTheRun", () => {
    const items = [
      movie("1", 20),
      movie("2", 25),
      movie("3", 35),
      movie("4", 10),
    ];
    const built = day(items, true, 30, 3, 2);
    expect(describeDay(built)).toEqual([
      "0-20:1",
      "20-45:2",
      "45-60:slate",
      "60-95:3",
      "95-105:4",
      "105-120:slate",
      "120-140:1",
      "140-165:2",
      "165-180:slate",
    ]);
  });

  it("noGapMeansNoSlateAndEveryBlockIsHalfOpenAndLongerThanZero", () => {
    const built = day([movie("1", 30), movie("2", 30)], true, 30, 2);
    expect(describeDay(built)).toEqual([
      "0-30:1",
      "30-60:2",
      "60-90:1",
      "90-120:2",
    ]);
    expect(built.blocks.every((it) => it.endMs > it.startMs)).toBe(true);
    // Half-open: each block ends exactly where the next begins, so an edge belongs to the later one.
    for (let index = 1; index < built.blocks.length; index++) {
      expect(built.blocks[index - 1].endMs).toBe(built.blocks[index].startMs);
    }
  });

  it("aRunWhoseSlotEqualsTheEpochStaysInTheCycle", () => {
    const built = day([movie("1", 120)], true, 30, 2);
    expect(describeDay(built)).toEqual(["0-120:1"]);
  });

  it("anEmptyPoolIsOneSlateForTheWholeDay", () => {
    const built = day([], true);
    expect(describeDay(built)).toEqual(["0-180:slate"]);
    expect(built.cycleRunCount).toBe(0);
  });

  it("aPoolOfItemsThatAreAllTooLongIsAnEmptyPool", () => {
    const built = day([movie("1", 121), movie("2", 400)], false, 30, 2);
    expect(describeDay(built)).toEqual(["0-120:slate"]);
  });

  it("aRunLongerThanTheEpochIsLeftOutOfTheCycle", () => {
    // Run [1, 2] is 130 minutes: longer than the 120-minute epoch, so it can never fit. Only run [3] is played.
    const items = [movie("1", 70), movie("2", 60), movie("3", 10)];
    const built = day(items, false, 30, 2, 2);
    expect(built.cycleRunCount).toBe(1);
    expect(describeDay(built)).toEqual(
      Array.from({ length: 12 }, (_, it) => `${it * 10}-${it * 10 + 10}:3`),
    );
  });

  it("theSlotNotTheRuntimeDecidesWhetherARunIsLeftOut", () => {
    // 100 minutes is within a 2 h epoch, but on a 60-minute grid its slot is 120 (fits); 130 would be 180 (left
    // out).
    const fits = day([movie("1", 100)], true, 60, 2);
    expect(describeDay(fits)).toEqual(["0-100:1", "100-120:slate"]);
    const pair = [movie("1", 70), movie("2", 60)];
    const tooLong = day(pair, true, 60, 2, 2);
    expect(tooLong.cycleRunCount).toBe(0);
    expect(describeDay(tooLong)).toEqual(["0-120:slate"]);
  });

  it("everyRunLongerThanTheEpochMakesTheDayOneSlate", () => {
    const items = [movie("1", 70), movie("2", 60)];
    const built = day(items, false, 30, 2, 2);
    expect(describeDay(built)).toEqual(["0-120:slate"]);
  });

  it("aDayOfOneSecondProgramsBuildsEightySixThousandFourHundredBlocks", () => {
    // minRuntimeSeconds = 1, unaligned, 24 hours: the largest number of blocks a day can have.
    const items = Array.from({ length: 50 }, (_, it) =>
      testItem(canonicalId(it.toString(16).padStart(32, "0")), {
        runtimeMs: 1_000n,
        createdAtMs: LONG_AGO,
      }),
    );
    const s = testSettings({
      orderingMode: "chronological",
      alignToGrid: false,
      epochHours: 24,
      startMinuteOfDay: 0,
      minRuntimeMs: 1_000n,
    });
    const built = buildDay(s, items, 0n, noFilms(), noWeights(), noKeeps());
    expect(built.blocks.length).toBe(86_400);
    expect(
      built.blocks.every((it) => scheduleBlockLengthMs(it) === 1_000n),
    ).toBe(true);
    expect(built.blocks[0].startMs).toBe(0n);
    expect(built.blocks[built.blocks.length - 1].endMs).toBe(MS_DAY);
    expect(scheduleBlockLengthMs(built.whatsOn(MS_DAY - 1n, 3).block)).toBe(
      1_000n,
    );
  });

  it("aDayCoversExactlyItsEpochForEveryGridAndEpochLength", () => {
    for (const gridMinutes of [15, 30, 60]) {
      for (const epochHours of [1, 2, 3, 6, 24]) {
        for (const aligned of [false, true]) {
          const items = [
            movie("1", 17),
            movie("2", 41),
            movie("3", 55),
            movie("4", 8),
          ];
          const built = day(items, aligned, gridMinutes, epochHours);
          const label = `grid ${gridMinutes}, ${epochHours} h, aligned ${aligned}`;
          const length = BigInt(epochHours) * MS_HOUR;
          const blocks = built.blocks;
          expect([label, blocks[0].startMs]).toEqual([label, 0n]);
          expect([label, blocks[blocks.length - 1].endMs]).toEqual([
            label,
            length,
          ]);
          for (let index = 1; index < blocks.length; index++) {
            expect([label, blocks[index - 1].endMs]).toEqual([
              label,
              blocks[index].startMs,
            ]);
            // Two slates are never adjacent: they would be one block.
            expect([
              label,
              blocks[index - 1].content.kind !== "Slate" ||
                blocks[index].content.kind !== "Slate",
            ]).toEqual([label, true]);
          }
          expect([label, blocks.every((it) => it.endMs <= length)]).toEqual([
            label,
            true,
          ]);
        }
      }
    }
  });
});
