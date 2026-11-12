// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { SchedulerSettings } from "../../model/schedule";
import { offsetMs } from "../../model/schedule";
import { canonicalId, type ScheduleItem } from "../../model/types";
import { floorDiv, floorMod } from "../../primitives/epochs";
import * as DayOracle from "../../testing/dayOracle";
import {
  LONG_AGO,
  MS_MINUTE,
  describeDay,
  idOf,
  movie,
  noFilms,
  noGroups,
  noKeeps,
  noWeights,
  testItem,
  testSettings,
} from "../../testing/schedulerSupport";
import { forAllCases, type SeededGen } from "../../testing/seededGen";
import { Day, buildDay } from "../day";
import { build as buildEpochPool } from "../epochPool";
import { seedN } from "../epochs";
import type { Run } from "../runs";
import { cycle as timelineCycle } from "../timeline";

// Ported from ContinuityTest.kt. The continuity guarantee (spec 08, Unit 3, Granny H1) for `chronological` and
// `randomInOrder` with an unchanged pool.
//
// Runs of the cycle are numbered along the continuous playout, forever: absolute run `k` is cycle run `k mod B` in lap
// `k div B`. A day that starts at cycle run `j` with `S` in lap `L` starts at absolute run `L * B + j`. The day plays
// `r = regularRunCount` runs from there, so `u = start + r` is the first run not started in the regular layout.
// The next day starts at absolute run `j'`. The guarantee: `j' >= u` (no run of the regular layout is played again) and
// the runs skipped are exactly `u..j'-1`, which add up to no more than the time left unused at the end of the day plus
// the lag `delta` of day n. With every slot equal to one grid slot, `delta` is 0 and nothing is skipped.

interface Channel {
  readonly settings: SchedulerSettings;
  readonly items: ScheduleItem[];
  readonly firstDay: bigint;
}

/** A generated channel whose days all have at least one run in the cycle (the maths needs a cycle to be in). */
function generate(gen: SeededGen, oneGridSlotEach: boolean): Channel {
  for (;;) {
    const channel = generateAny(gen, oneGridSlotEach);
    const s = channel.settings;
    const theCycle = timelineCycle(
      s,
      buildEpochPool(s, channel.items, 0n),
      seedN(s.seed, 0n),
      noGroups(),
    );
    if (theCycle.length > 0) return channel;
  }
}

function generateAny(gen: SeededGen, oneGridSlotEach: boolean): Channel {
  const grid = gen.pick([15, 30, 60]);
  const epochHours = gen.pick([1, 2, 3, 4, 6, 8, 12, 24]);
  const orderingMode = gen.pick(["chronological", "randomInOrder"] as const);
  const seed = gen.nextULong();
  const blockLength = oneGridSlotEach ? 1 : gen.pick([1, 1, 2, 3]);
  const alignToGrid = oneGridSlotEach || gen.chance(70);
  const utcOffsetMinutes = gen.nextIntIn(-48, 56) * 15;
  const startMinuteOfDay = grid * gen.nextInt(1440 / grid);
  const settings = testSettings({
    orderingMode,
    seed,
    blockLength,
    alignToGrid,
    gridMinutes: grid,
    epochHours,
    utcOffsetMinutes,
    startMinuteOfDay,
  });
  const count = gen.nextIntIn(2, 12);
  const items: ScheduleItem[] = [];
  for (let it = 0; it < count; it++) {
    const minutes = oneGridSlotEach
      ? gen.nextIntIn(1, grid)
      : gen.pick([7, 22, 30, 41, 55, 62, 90, 118, 150]);
    const id = canonicalId(gen.hexId());
    if (gen.chance(50)) {
      items.push({
        id,
        kind: "Episode",
        runtimeMs: BigInt(minutes) * MS_MINUTE,
        createdAtMs: LONG_AGO,
        deletedAtMs: null,
        premiereDate: null,
        productionYear: null,
        seriesId: idOf(gen.pick(["a", "b"])),
        seasonNumber: 1,
        episodeNumber: it + 1,
      });
    } else {
      items.push(
        testItem(id, {
          runtimeMs: BigInt(minutes) * MS_MINUTE,
          createdAtMs: LONG_AGO,
        }),
      );
    }
  }
  return { settings, items, firstDay: BigInt(gen.nextIntIn(-4, 4)) };
}

/** What the test needs to know about one day of a channel with a fixed pool. */
interface Position {
  readonly day: Day;
  readonly absoluteStart: bigint;
  readonly lag: bigint;
  readonly cycle: readonly Run[];
  readonly slots: readonly bigint[];
  readonly firstUnstarted: bigint;
}

function position(
  settings: SchedulerSettings,
  items: readonly ScheduleItem[],
  n: bigint,
): Position {
  const day = buildDay(settings, items, n, noFilms(), noWeights(), noKeeps());
  const pool = buildEpochPool(settings, items, n);
  const theCycle = timelineCycle(
    settings,
    pool,
    seedN(settings.seed, n),
    noGroups(),
  );
  const slots = theCycle.map((it) => DayOracle.slot(settings, it));
  const total = slots.reduce((sum, it) => sum + it, 0n);
  const sOnClock = day.startMs + offsetMs(settings);
  const pos = floorMod(sOnClock, total);
  const before = slots
    .slice(0, day.startRunIndex)
    .reduce((sum, it) => sum + it, 0n);
  const absoluteStart =
    floorDiv(sOnClock, total) * BigInt(theCycle.length) +
    BigInt(day.startRunIndex);
  return {
    day,
    absoluteStart,
    lag: pos - before,
    cycle: theCycle,
    slots,
    firstUnstarted: absoluteStart + BigInt(day.regularRunCount),
  };
}

describe("Continuity", () => {
  it("withAnUnchangedPoolNoRunIsRepeatedAndTheSkippedRunsAreExactlyUToJMinusOne", () => {
    let seamsWithASkip = 0;
    forAllCases("continuity", 0xc0471n, 1000, (gen) => {
      const channel = generate(gen, false);
      const s = channel.settings;
      let today = position(s, channel.items, channel.firstDay);
      for (let step = 1n; step <= 4n; step++) {
        const tomorrow = position(s, channel.items, channel.firstDay + step);
        const b = BigInt(today.cycle.length);
        // The pool is unchanged, so the cycle is.
        expect(tomorrow.cycle).toEqual(today.cycle);

        // The regular layout of day n played absolute runs [start, u): check the blocks say so.
        const played: ScheduleItem[] = [];
        for (let it = 0; it < today.day.regularRunCount; it++) {
          const index = Number(floorMod(today.absoluteStart + BigInt(it), b));
          played.push(...today.cycle[index].items);
        }
        const programs = today.day.blocks.filter(
          (it) => it.content.kind === "Program",
        );
        expect(
          programs.slice(0, played.length).map((it) => it.content),
        ).toEqual(
          played.map((it) => ({
            kind: "Program",
            itemId: it.id,
            mediaStartOffsetMs: 0n,
          })),
        );
        // Day n+1 starts at run j' exactly at its S.
        const firstOfTomorrow =
          tomorrow.cycle[Number(floorMod(tomorrow.absoluteStart, b))].items[0];
        expect(tomorrow.day.blocks[0].content).toEqual({
          kind: "Program",
          itemId: firstOfTomorrow.id,
          mediaStartOffsetMs: 0n,
        });

        const u = today.firstUnstarted;
        const jNext = tomorrow.absoluteStart;
        expect([
          `run ${u - 1n} or earlier would be played again: u = ${u}, j' = ${jNext}`,
          jNext >= u,
        ]).toEqual([
          `run ${u - 1n} or earlier would be played again: u = ${u}, j' = ${jNext}`,
          true,
        ]);
        // The skipped runs are u..j'-1; they fit in the unused time plus the lag.
        let skippedSlots = 0n;
        for (let it = u; it < jNext; it++) {
          skippedSlots += today.slots[Number(floorMod(it, b))];
        }
        let regularSlots = 0n;
        for (let it = 0; it < today.day.regularRunCount; it++) {
          regularSlots +=
            today.slots[Number(floorMod(today.absoluteStart + BigInt(it), b))];
        }
        const unused = today.day.endMs - (today.day.startMs + regularSlots);
        const room = unused + today.lag;
        expect([
          `skipped ${skippedSlots} ms > unused ${unused} ms + lag ${today.lag} ms`,
          skippedSlots <= room,
        ]).toEqual([
          `skipped ${skippedSlots} ms > unused ${unused} ms + lag ${today.lag} ms`,
          true,
        ]);
        if (jNext > u) seamsWithASkip++;
        today = tomorrow;
      }
    });
    expect(seamsWithASkip).toBeGreaterThan(0);
  });

  it("theLagIsLessThanTheSlotOfTheRunTheDayStartsAt", () => {
    forAllCases("continuity lag bound", 0x1a6n, 1000, (gen) => {
      const channel = generate(gen, false);
      for (let step = 0n; step <= 3n; step++) {
        const p = position(
          channel.settings,
          channel.items,
          channel.firstDay + step,
        );
        const slot = p.slots[p.day.startRunIndex];
        expect([
          `lag ${p.lag}, slot ${slot}`,
          p.lag >= 0n && p.lag < slot,
        ]).toEqual([`lag ${p.lag}, slot ${slot}`, true]);
      }
    });
  });

  it("whenEverySlotIsOneGridSlotNothingIsSkipped", () => {
    forAllCases("continuity without skips", 0x5106n, 1000, (gen) => {
      const channel = generate(gen, true);
      const s = channel.settings;
      let today = position(s, channel.items, channel.firstDay);
      expect(today.lag).toBe(0n);
      for (let step = 1n; step <= 4n; step++) {
        const tomorrow = position(s, channel.items, channel.firstDay + step);
        expect(tomorrow.lag).toBe(0n);
        // A skip at the seam, or a repeat.
        expect(tomorrow.absoluteStart).toBe(today.firstUnstarted);
        today = tomorrow;
      }
    });
  });

  it("equalSlotsAloneAreNotEnough", () => {
    // Three 90-minute movies on a 30-minute grid: every slot is 90 minutes, but that is three grid slots, not one.
    // A 4-hour day starting at 00:30 begins 30 minutes into run 0 of the continuous playout (lag 30), plays runs 0
    // and 1 (180 minutes), cannot fit run 2 in the last 60 minutes, and the next day starts at run 0 of the next
    // lap: run 2 is skipped (reference, 2026-10-16: equal slots with a lag).
    const s = testSettings({
      orderingMode: "chronological",
      alignToGrid: true,
      gridMinutes: 30,
      epochHours: 4,
      startMinuteOfDay: 30,
    });
    const items = [movie("1", 90), movie("2", 90), movie("3", 90)];
    const today = position(s, items, 0n);
    expect(today.lag).toBe(30n * MS_MINUTE);
    expect(today.firstUnstarted).toBe(2n);
    expect(describeDay(today.day)).toEqual([
      "30-120:1",
      "120-210:2",
      "210-270:slate",
    ]);
    const tomorrow = position(s, items, 1n);
    expect(tomorrow.absoluteStart).toBe(3n);
    expect(tomorrow.lag).toBe(0n);
  });
});
