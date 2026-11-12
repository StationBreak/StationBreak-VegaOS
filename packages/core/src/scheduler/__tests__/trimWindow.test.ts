// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { titleKeepsOf, TITLE_KEEPS_NONE } from "../../model/schedule";
import type { TitleKeeps } from "../../model/schedule";
import type { CanonicalId, ScheduleItem } from "../../model/types";
import {
  MS_MINUTE,
  episodeOf,
  filmOf,
  hexIdOf,
  noFilms,
  noKeeps,
  noWeights,
  seriesIdOf,
  testSettings,
} from "../../testing/schedulerSupport";
import { buildDay } from "../day";
import {
  build as buildEpochPool,
  buildDay as buildEpochDay,
  dayPool,
} from "../epochPool";
import { apply } from "../trimWindow";

// Ported from TrimWindowTest.kt. Kotlin's `EpochPool.build(settings, items, n, keeps)` is `buildDay` of the epoch pool
// module, and its three-argument `build` is `build`.

const show = seriesIdOf(1);

function keeps(capMinutes: number, title: CanonicalId = show): TitleKeeps {
  return titleKeepsOf(new Map([[title, BigInt(capMinutes) * MS_MINUTE]]));
}

// Episodes whose IDs run against their numbers, so the in-group order is not the ID order.
function episodes(...minutes: number[]): ScheduleItem[] {
  return minutes.map((m, index) => ({
    ...episodeOf(1, 100 - index, m),
    id: hexIdOf(1, 100 - index),
    episodeNumber: index + 1,
  }));
}

function numbers(items: readonly ScheduleItem[]): number[] {
  return items.map((it) => it.episodeNumber as number).sort((a, b) => a - b);
}

function kept(
  pool: readonly ScheduleItem[],
  n: bigint,
  k: TitleKeeps,
): number[] {
  return numbers(apply(pool, n, k));
}

function floorMod(a: bigint, b: bigint): bigint {
  return ((a % b) + b) % b;
}

function byId(a: ScheduleItem, b: ScheduleItem): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

describe("TrimWindow", () => {
  it("theTrimWindowMovesOnEachDayAndWraps", () => {
    const pool = episodes(20, 20, 20, 20, 20, 20, 20, 20, 20, 20);
    const k = keeps(60);
    expect(kept(pool, 0n, k)).toEqual([1, 2, 3]);
    expect(kept(pool, 1n, k)).toEqual([4, 5, 6]);
    expect(kept(pool, 2n, k)).toEqual([7, 8, 9]);
    expect(kept(pool, 3n, k)).toEqual([1, 2, 10]);
    const seen = new Set<number>();
    for (let n = 0n; n < 4n; n++)
      for (const it of kept(pool, n, k)) seen.add(it);
    expect(seen).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
  });

  it("theCountIsTheInGroupPrefixUnderTheCap", () => {
    const pool = episodes(22, 22, 44, 22);
    const k = keeps(60);
    expect(kept(pool, 0n, k)).toEqual([1, 2]);
    expect(kept(pool, 1n, k)).toEqual([3, 4]);
    expect(kept(pool, 2n, k)).toEqual([1, 2]);
    expect(kept(pool, -1n, k)).toEqual([3, 4]);
    // The input order plays no part.
    expect(kept([...pool].reverse(), 1n, k)).toEqual(kept(pool, 1n, k));
  });

  it("aFirstItemOverTheCapStillKeepsOne", () => {
    const pool = episodes(22, 22, 44, 22);
    const k = keeps(20);
    for (let n = -5n; n <= 5n; n++) {
      expect([`day ${n}`, kept(pool, n, k)]).toEqual([
        `day ${n}`,
        [Number(floorMod(n, 4n)) + 1],
      ]);
    }
  });

  it("noKeepsKeepsEverything", () => {
    const pool = episodes(22, 22, 44, 22);
    const all = pool.map((it) => it.id).sort();
    expect(apply(pool, 3n, TITLE_KEEPS_NONE)).toEqual(pool);
    // A cap that holds the whole series, and a cap for a series that is not in the pool (the output is sorted).
    expect(apply(pool, 3n, keeps(110)).map((it) => it.id)).toEqual(all);
    expect(
      apply(pool, 3n, keeps(10, seriesIdOf(9))).map((it) => it.id),
    ).toEqual(all);
  });

  it("filmsAreNeverWindowed", () => {
    const film = filmOf(1, 90);
    const orphan = { ...episodeOf(2, 1, 20), seriesId: null };
    const pool = [...episodes(22, 22, 44, 22), film, orphan].sort(byId);
    const k = titleKeepsOf(
      new Map<CanonicalId, bigint>([
        [show, 20n * MS_MINUTE],
        [film.id, 1n],
        [orphan.id, 1n],
      ]),
    );
    const result = apply(pool, 0n, k).map((it) => it.id);
    expect(result.includes(film.id)).toBe(true);
    expect(result.includes(orphan.id)).toBe(true);
    expect(result.length).toBe(3);
  });

  it("negativeDaysUseFloorMod", () => {
    const pool = episodes(20, 20, 20, 20, 20, 20, 20);
    const k = keeps(40);
    const longMin = -9_223_372_036_854_775_808n;
    const longMax = 9_223_372_036_854_775_807n;
    for (const n of [-1n, -7n, -8n, -100n, longMin, longMax]) {
      const start = Number(floorMod(floorMod(n, 7n) * 2n, 7n));
      const expected = [start, (start + 1) % 7]
        .map((it) => it + 1)
        .sort((a, b) => a - b);
      expect([`day ${n}`, kept(pool, n, k)]).toEqual([`day ${n}`, expected]);
    }
  });

  it("theWindowIsTheLastStepOfThePool", () => {
    const settings = testSettings();
    const inPool = episodes(20, 20, 20, 20);
    // A fifth episode added after the cut-off is not in the pool: it counts toward neither the prefix nor the size.
    const late = {
      ...episodeOf(1, 5, 20),
      id: hexIdOf(1, 5),
      createdAtMs: 9_223_372_036_854_775_807n / 4n,
    };
    const pool = buildEpochDay(settings, [...inPool, late], 0n, keeps(40));
    expect(numbers(pool)).toEqual([1, 2]);
  });

  it("aRestoredDayEqualsAFreshBuildWithKeeps", () => {
    const settings = testSettings();
    const pool = buildEpochPool(settings, episodes(20, 20, 20, 20, 20, 20), 1n);
    const fresh = buildDay(
      settings,
      pool,
      1n,
      noFilms(),
      noWeights(),
      keeps(40),
    );
    // The day pool is the pool after the window; a day restored from it is built with NONE.
    expect(numbers(fresh.pool)).toEqual([3, 4]);
    const restored = buildDay(
      settings,
      fresh.pool,
      1n,
      noFilms(),
      noWeights(),
      noKeeps(),
    );
    expect(restored.blocks).toEqual(fresh.blocks);
    expect(restored.pool).toEqual(fresh.pool);
    const aired = restored.blocks.flatMap((it) =>
      it.content.kind === "Program" ? [it.content.itemId] : [],
    );
    expect(new Set(aired)).toEqual(new Set(fresh.pool.map((it) => it.id)));
  });

  it("theDayPoolIsTheWindowOfThePoolAndBuildDayUsesIt", () => {
    const settings = testSettings();
    const pool = buildEpochPool(settings, episodes(20, 20, 20, 20, 20, 20), 1n);
    const windowed = dayPool(pool, 1n, keeps(40));
    expect(numbers(windowed)).toEqual([3, 4]);
    expect(dayPool(pool, 1n, noKeeps())).toEqual(pool);
    expect(
      buildDay(settings, pool, 1n, noFilms(), noWeights(), keeps(40)).pool,
    ).toEqual(windowed);
  });

  it("thePublicPoolBuilderNeverWindows", () => {
    const settings = testSettings();
    const pool = buildEpochPool(settings, episodes(20, 20, 20, 20, 20, 20), 1n);
    expect(pool.length).toBe(6);
  });
});
