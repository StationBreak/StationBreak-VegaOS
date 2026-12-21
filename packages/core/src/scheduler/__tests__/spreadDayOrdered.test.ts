// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from SpreadDayOrderedTest.kt.

import {
  BREAK,
  gridMs,
  offsetMs,
  programContent,
  scheduleBlockLengthMs,
} from "../../model/schedule";
import type { ScheduleBlock } from "../../model/schedule";
import type { CanonicalId, ScheduleItem } from "../../model/types";
import {
  LONG_AGO,
  MS_HOUR,
  MS_MINUTE,
  SCHEDULED_MODES,
  episode,
  hexIdOf,
  movie,
  noFilms,
  noKeeps,
  noWeights,
  testItem,
  testSettings,
} from "../../testing/schedulerSupport";
import * as DayOracle from "../../testing/dayOracle";
import {
  SpreadCases,
  assertTiles,
  spreadSettings,
} from "../../testing/spreadSupport";
import type { Laid } from "../../testing/spreadSupport";
import { buildDay } from "../day";
import { layoutTail } from "../dayTail";
import { floorMod } from "../../primitives/epochs";
import { MIN_CARD_MS } from "../spread";

/**
 * The spread end of the day (rules format version 5) for the ordered modes and on the grid, worked by hand in whole
 * minutes, and whole days built with `buildDay` and `layoutTail`.
 */

const cases = new SpreadCases();
const chronological = spreadSettings("chronological");
const chronologicalGrid = spreadSettings("chronological", { grid: true });
const n = 20_000n;

/** 30 seconds. */
const HALF_MINUTE = 30_000n;

/** A regular layout of one run of [item] from minute 0. */
function alone(item: ScheduleItem): Laid {
  return cases.laid(0, [[item]]);
}

function programmeId(block: ScheduleBlock): CanonicalId {
  if (block.content.kind !== "Program") throw new Error("not a programme");
  return block.content.itemId;
}

function itemOf(
  items: readonly ScheduleItem[],
  block: ScheduleBlock,
): ScheduleItem {
  const item = items.find((it) => it.id === programmeId(block));
  if (item === undefined) throw new Error("no item for the block");
  return item;
}

function lastProgrammeEnd(blocks: readonly ScheduleBlock[]): bigint {
  const programmes = blocks.filter((it) => it.content.kind === "Program");
  return programmes[programmes.length - 1].endMs;
}

function gridItems(): readonly ScheduleItem[] {
  return [
    movie("1", 95),
    movie("2", 47),
    episode("3", "a", 1, 1, 22),
    episode("4", "a", 1, 2, 23),
    episode("5", "a", 1, 3, 44),
    movie("6", 130),
    movie("7", 61),
    episode("8", "b", 1, 1, 30),
    episode("9", "b", 1, 2, 31),
    episode("c", "b", 1, 3, 26),
  ];
}

describe("SpreadDayOrdered", () => {
  it("anOrderedChannelUsesGroupedBestFitInOrderAtTheEnd", () => {
    const films = Array.from({ length: 10 }, (_, k) =>
      cases.single(`f${k + 1}`, 140),
    );
    const x1 = cases.ep("x1", 1, 1, 15);
    const x2 = cases.ep("x2", 1, 2, 30);
    const y1 = cases.ep("y1", 2, 1, 20);
    // The grouped fit takes x1 and y1 (35 of 40). The 5 minutes left are five 1-minute cards, the last one before
    // the fill, so the day ends on a programme.
    const blocks = cases.spreadOf(
      chronological,
      cases.laid(
        0,
        films.map((it) => [it]),
      ),
      [x1, x2, y1],
      0,
      1440,
    );
    const expected = [
      "0-140:f1",
      "140-280:f2",
      "280-281:break",
      "281-421:f3",
      "421-561:f4",
      "561-562:break",
      "562-702:f5",
      "702-842:f6",
      "842-843:break",
      "843-983:f7",
      "983-1123:f8",
      "1123-1124:break",
      "1124-1264:f9",
      "1264-1404:f10",
      "1404-1405:break",
      "1405-1420:x1",
      "1420-1440:y1",
    ];
    expect(cases.describe(blocks)).toEqual(expected);
  });

  it("anOrderedCardUnderAMinuteComesAfterTheFill", () => {
    // 40 minutes are left after f; the fill s is 30 s shorter, so the one card is 30 s and goes after s, at the
    // very end of the day, not between f and s.
    const f = cases.single("f", 1400);
    const short = testItem(hexIdOf(0x900, 0), {
      runtimeMs: 40n * MS_MINUTE - HALF_MINUTE,
      createdAtMs: LONG_AGO,
    });
    const s = cases.named(short, "s");
    const blocks = cases.spreadOf(chronological, alone(f), [s], 0, 1440);
    const expected = [
      {
        startMs: 0n,
        endMs: 1400n * MS_MINUTE,
        content: programContent(f.id),
      },
      {
        startMs: 1400n * MS_MINUTE,
        endMs: 1440n * MS_MINUTE - HALF_MINUTE,
        content: programContent(s.id),
      },
      {
        startMs: 1440n * MS_MINUTE - HALF_MINUTE,
        endMs: 1440n * MS_MINUTE,
        content: BREAK,
      },
    ];
    expect(blocks).toEqual(expected);
  });

  it("anOrderedChannelNeverFillsLessThanFirstFit", () => {
    // The grouped fit sees only the first 64 shorts (30 of 40 minutes); first fit reaches z beyond them.
    const s = Array.from({ length: 64 }, (_, k) => cases.single(`s${k}`, 15));
    const z = cases.single("z", 10);
    const capped = cases.spreadOf(
      chronological,
      alone(cases.single("f", 1400)),
      [...s, z],
      0,
      1440,
    );
    expect(cases.describe(capped)).toEqual([
      "0-1400:f",
      "1400-1415:s0",
      "1415-1430:s1",
      "1430-1440:z",
    ]);
    // A tie keeps the grouped fit: {12, 18} over first fit's {10, 12, 8}.
    const w = [
      cases.single("w10", 10),
      cases.single("w12", 12),
      cases.single("w18", 18),
      cases.single("w8", 8),
    ];
    const tie = cases.spreadOf(
      chronological,
      alone(cases.single("g", 1410)),
      w,
      0,
      1440,
    );
    expect(cases.describe(tie)).toEqual([
      "0-1410:g",
      "1410-1422:w12",
      "1422-1440:w18",
    ]);
    // On the grid: the capped best fit takes one 70 (slot 90) and the extra pass t1, ending at 1420; first fit
    // takes s1, t1 and t2, ending at 1425, and is kept.
    const first = cases.single("g40", 40);
    const long = Array.from({ length: 63 }, (_, k) =>
      cases.single(`g70-${k + 2}`, 70),
    );
    const t1 = cases.single("t1", 10);
    const t2 = cases.single("t2", 15);
    const visit = [first, ...long, t1, t2];
    const grid = cases.spreadOf(
      chronologicalGrid,
      alone(cases.single("h", 1320)),
      visit,
      0,
      1440,
    );
    const expected = [
      "0-1320:h",
      "1320-1360:g40",
      "1360-1380:slate",
      "1380-1390:t1",
      "1390-1410:slate",
      "1410-1425:t2",
      "1425-1440:break",
    ];
    expect(cases.describe(grid)).toEqual(expected);
  });

  it("aGridExtraPassNeverSkipsAnEarlierEpisode", () => {
    const x1 = cases.ep("x1", 1, 1, 35);
    const singles = Array.from({ length: 63 }, (_, k) =>
      cases.single(`s${k + 1}`, 40),
    );
    const z1 = cases.ep("z1", 2, 1, 40);
    const z2 = cases.ep("z2", 2, 2, 10);
    // Best fit is capped at x1 and the 63 singles: it takes x1 (slot 60). 30 minutes are left after the next mark:
    // z2 would fit, but z1 comes first in its group and does not, so nothing is added.
    const f = cases.single("f", 1350);
    const skipped = cases.spreadOf(
      chronologicalGrid,
      alone(f),
      [x1, ...singles, z1, z2],
      0,
      1440,
    );
    expect(cases.describe(skipped)).toEqual([
      "0-1350:f",
      "1350-1385:x1",
      "1385-1440:break",
    ]);
    // x2, right after x1 (the group's chosen prefix), is added.
    const x2 = cases.ep("x2", 1, 2, 20);
    const added = cases.spreadOf(
      chronologicalGrid,
      alone(f),
      [x1, ...singles, x2],
      0,
      1440,
    );
    expect(cases.describe(added)).toEqual([
      "0-1350:f",
      "1350-1385:x1",
      "1385-1410:slate",
      "1410-1430:x2",
      "1430-1440:break",
    ]);
  });

  it("anOrderedGridChannelKeepsItsEndOnTheGrid", () => {
    const items = gridItems();
    for (const mode of ["chronological", "inOrder"] as const) {
      for (const seed of [1n, 2n, 3n, 4n, 5n, 6n]) {
        const spread = testSettings({
          orderingMode: mode,
          seed,
          leftover: "Spread",
        });
        const day = buildDay(spread, items, n, noFilms(), noWeights());
        assertTiles(day.blocks, day.startMs, day.endMs, true);
        for (const block of day.blocks) {
          if (block.content.kind === "Program") {
            expect(
              floorMod(block.startMs + offsetMs(spread), gridMs(spread)),
            ).toBe(0n);
          }
        }
        const breaks = day.blocks.flatMap((block, index) =>
          block.content.kind === "Break" ? [index] : [],
        );
        expect(breaks.every((it) => it === day.blocks.length - 1)).toBe(true);
        expect(day.blocks[day.blocks.length - 1].content.kind !== "Slate").toBe(
          true,
        );
        const gather = buildDay(
          { ...spread, leftover: "Gather" },
          items,
          n,
          noFilms(),
          noWeights(),
        );
        expect(
          lastProgrammeEnd(day.blocks) >= lastProgrammeEnd(gather.blocks),
        ).toBe(true);
      }
    }
  });

  it("gatherIsUnchanged", () => {
    const items = gridItems();
    for (const mode of SCHEDULED_MODES) {
      for (const grid of [true, false]) {
        for (const seed of [1n, 2n, 3n, 4n, 5n]) {
          const s = testSettings({
            orderingMode: mode,
            seed,
            alignToGrid: grid,
            blockLength: 2,
            leftover: "Gather",
          });
          const day = buildDay(s, items, n, noFilms(), noWeights());
          expect(day.blocks).toEqual(DayOracle.blocks(s, items, n));
          expect(day.blocks.some((it) => it.content.kind === "Break")).toBe(
            false,
          );
          // Gather never reads what aired before the tail.
          const from = day.startMs + 9n * MS_HOUR;
          const before = day.blocks
            .filter((it) => it.endMs <= from && it.content.kind === "Program")
            .map((it) => ({ item: itemOf(items, it), endMs: it.endMs }));
          const ids = new Set(before.map((it) => it.item.id));
          const tail = layoutTail(
            s,
            day.pool,
            n,
            noFilms(),
            noWeights(),
            from,
            ids,
            before,
            noKeeps(),
          );
          const plain = layoutTail(
            s,
            day.pool,
            n,
            noFilms(),
            noWeights(),
            from,
            ids,
            [],
            noKeeps(),
          );
          expect(tail).toEqual(plain);
        }
      }
    }
  });

  it("anAllMovieDayHasNoAdjacentBreaksAndMinuteCards", () => {
    const films = Array.from({ length: 15 }, (_, k) =>
      cases.single(`m${k}`, 85 + ((k * 7) % 50)),
    );
    let withBreaks = 0;
    for (const mode of ["shuffle", "curated"] as const) {
      for (const seed of [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 9n, 10n]) {
        const s = testSettings({
          orderingMode: mode,
          seed,
          alignToGrid: false,
          leftover: "Spread",
        });
        const day = buildDay(s, films, n, noFilms(), noWeights());
        assertTiles(day.blocks, day.startMs, day.endMs, false);
        const breaks = day.blocks.flatMap((block, index) =>
          block.content.kind === "Break" ? [index] : [],
        );
        if (breaks.length > 0) withBreaks++;
        expect(breaks.length <= 9).toBe(true);
        for (let i = 1; i < breaks.length; i++) {
          const between = day.blocks
            .slice(breaks[i - 1] + 1, breaks[i])
            .filter((it) => it.content.kind === "Program").length;
          expect(between >= 2).toBe(true);
        }
        const total = breaks.reduce(
          (sum, index) => sum + scheduleBlockLengthMs(day.blocks[index]),
          0n,
        );
        if (total >= MIN_CARD_MS) {
          expect(
            breaks.every(
              (it) => scheduleBlockLengthMs(day.blocks[it]) >= MIN_CARD_MS,
            ),
          ).toBe(true);
        }
        // Two breaks are never at neighbouring boundaries, so at most every other film is followed by one.
        const programmes = day.blocks.filter(
          (it) => it.content.kind === "Program",
        ).length;
        expect(breaks.length * 2 <= programmes + 1).toBe(true);
      }
    }
    expect(withBreaks > 0).toBe(true);
  });

  it("aOneHourSpreadDayHasAtMostOneBreakAtItsEnd", () => {
    const shorts = Array.from({ length: 9 }, (_, k) =>
      cases.single(`o${k}`, 7 + 3 * k),
    );
    for (const seed of [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 9n, 10n]) {
      const s = testSettings({
        orderingMode: "shuffle",
        seed,
        alignToGrid: false,
        epochHours: 1,
        leftover: "Spread",
      });
      const day = buildDay(s, shorts, n, noFilms(), noWeights());
      assertTiles(day.blocks, day.startMs, day.endMs, false);
      const breaks = day.blocks.flatMap((block, index) =>
        block.content.kind === "Break" ? [index] : [],
      );
      expect(breaks.every((it) => it === day.blocks.length - 1)).toBe(true);
    }
  });

  it("aSpreadTailFromTheDayStartIsTheDayAndALaterOneTilesTheRest", () => {
    const items = gridItems();
    for (const mode of ["shuffle", "chronological", "curated"] as const) {
      const s = testSettings({
        orderingMode: mode,
        alignToGrid: false,
        leftover: "Spread",
      });
      const built = buildDay(s, items, n, noFilms(), noWeights());
      const whole = layoutTail(
        s,
        built.pool,
        n,
        noFilms(),
        noWeights(),
        built.startMs,
        new Set(),
        [],
        noKeeps(),
      );
      expect(whole).toEqual(built.blocks);
      const from = built.startMs + 9n * MS_HOUR;
      const before = built.blocks.filter(
        (it) => it.startMs < from && it.content.kind === "Program",
      );
      const aired = new Set(before.map(programmeId));
      const pastAirings = before.map((it) => ({
        item: itemOf(items, it),
        endMs: it.endMs < from ? it.endMs : from,
      }));
      const tail = layoutTail(
        s,
        built.pool,
        n,
        noFilms(),
        noWeights(),
        from,
        aired,
        pastAirings,
        noKeeps(),
      );
      assertTiles(tail, from, built.endMs, false);
    }
  });
});
