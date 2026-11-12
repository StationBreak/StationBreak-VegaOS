// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ProgramContent, SchedulerSettings } from "../../model/schedule";
import type { ScheduleItem } from "../../model/types";
import {
  episodeOf,
  filmOf,
  noFilms,
  noGroups,
  noKeeps,
  noWeights,
  testSettings,
} from "../../testing/schedulerSupport";
import { curatedRuns } from "../curatedWalk";
import { Day, buildDay } from "../day";
import { seedN } from "../epochs";

// Ported from CuratedDayTest.kt.

function settings(
  alignToGrid: boolean,
  hours = 24,
  seed = 5n,
): SchedulerSettings {
  return testSettings({
    orderingMode: "curated",
    seed,
    alignToGrid,
    epochHours: hours,
  });
}

function pool(): ScheduleItem[] {
  const series = [1, 2, 3, 4].flatMap((s) =>
    Array.from({ length: 40 }, (_, i) => episodeOf(s, i + 1, 22)),
  );
  return [...series, ...Array.from({ length: 8 }, (_, i) => filmOf(i + 1, 95))];
}

function programs(day: Day): ProgramContent[] {
  return day.blocks.flatMap((it) =>
    it.content.kind === "Program" ? [it.content] : [],
  );
}

function build(
  s: SchedulerSettings,
  items: readonly ScheduleItem[],
  n: bigint,
) {
  return buildDay(s, items, n, noFilms(), noWeights(), noKeeps());
}

describe("CuratedDay", () => {
  it("aCuratedDayStartsAtRunZeroEachDay", () => {
    const s = settings(true);
    for (let n = -3n; n <= 30n; n++) {
      const day = build(s, pool(), n);
      expect([`day ${n}`, day.startRunIndex]).toEqual([`day ${n}`, 0]);
      const walk = curatedRuns(pool(), seedN(s.seed, n), noGroups(), s);
      expect([`day ${n}`, programs(day)[0].itemId]).toEqual([
        `day ${n}`,
        walk[0].items[0].id,
      ]);
      expect(day.blocks[0].startMs).toBe(day.startMs);
    }
  });

  it("theGapRestartsEachDay", () => {
    // Two series only, so within a day they take turns (nothing is ready, the longest gap goes first). A walk that
    // carried its state over midnight would not start a day with the title that ended the one before while that
    // title's gap (3 h) has not run out and the other is ready. Each day starts afresh, so on such a day the
    // title that ended today starts tomorrow.
    const two = [1, 2].flatMap((s) =>
      Array.from({ length: 60 }, (_, i) => episodeOf(s, i + 1, 40)),
    );
    const s = settings(false);
    let barredIfCarried = 0;
    for (let n = 0n; n <= 60n; n++) {
      const today = build(s, two, n);
      const tomorrow = build(s, two, n + 1n);
      const fresh = curatedRuns(two, seedN(s.seed, n + 1n), noGroups(), s);
      const firstTomorrow = programs(tomorrow)[0].itemId;
      expect([`day ${n + 1n}`, firstTomorrow]).toEqual([
        `day ${n + 1n}`,
        fresh[0].items[0].id,
      ]);
      const lastBlock = [...today.blocks]
        .reverse()
        .find((it) => it.content.kind === "Program");
      if (lastBlock === undefined || lastBlock.content.kind !== "Program") {
        throw new Error("a day with a program");
      }
      const lastToday = lastBlock.content.itemId;
      const sameSeries =
        (two.find((it) => it.id === lastToday) as ScheduleItem).seriesId ===
        (two.find((it) => it.id === firstTomorrow) as ScheduleItem).seriesId;
      // The last title aired less than its gap before tomorrow starts, and the other series had its turn
      // earlier: a carried walk would have to start tomorrow with the other series.
      const gapOpen =
        tomorrow.startMs - lastBlock.startMs <
        (s.curated as { repeatGapMs: bigint }).repeatGapMs;
      if (sameSeries && gapOpen) barredIfCarried++;
    }
    // A day on which a carried gap would have chosen the other series.
    expect(barredIfCarried).toBeGreaterThan(0);
  });

  it("cappedSettingsBesideCuratedAreIgnored", () => {
    // A scheduler handed caps with the curated order (a rules file cannot say so) plays the day it would without
    // them: the curated walk reads no caps.
    const bare = settings(true);
    const capped = { ...bare, caps: { series: 1, film: 1 } };
    for (let n = 0n; n <= 5n; n++) {
      const without = build(bare, pool(), n);
      const withCaps = build(capped, pool(), n);
      expect([`day ${n}`, withCaps.blocks]).toEqual([
        `day ${n}`,
        without.blocks,
      ]);
    }
  });

  it("aCuratedDayTilesItsEpoch", () => {
    for (const align of [true, false]) {
      const s = settings(align);
      for (let n = -30n; n <= 29n; n++) {
        const day = build(s, pool(), n);
        expect(day.blocks[0].startMs).toBe(day.startMs);
        expect(day.blocks[day.blocks.length - 1].endMs).toBe(day.endMs);
        for (let i = 1; i < day.blocks.length; i++) {
          expect([
            `align ${align} day ${n} block ${i}`,
            day.blocks[i - 1].endMs,
          ]).toEqual([
            `align ${align} day ${n} block ${i}`,
            day.blocks[i].startMs,
          ]);
        }
        expect(day.blocks.every((it) => it.endMs > it.startMs)).toBe(true);
      }
    }
  });

  it("thePlannedEndWrapsLikeShuffle", () => {
    // One-hour days of three films: when the next film in the cycle does not fit, the fill goes on from the start
    // of the cycle, so a short film at the start of the cycle may air a second time.
    const films = [filmOf(1, 5), filmOf(2, 30), filmOf(3, 45)];
    let wrapped = false;
    for (let seed = 1n; seed <= 200n; seed++) {
      const s = settings(false, 1, seed);
      const day = build(s, films, 0n);
      const ids = programs(day).map((it) => it.itemId);
      if (ids.length !== new Set(ids).size) wrapped = true;
    }
    expect(wrapped).toBe(true);
  });
});
