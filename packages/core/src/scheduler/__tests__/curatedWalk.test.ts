// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  titleWeightsOf,
  type SchedulerSettings,
  type TitleWeights,
} from "../../model/schedule";
import {
  FilmCollections,
  type CanonicalId,
  type ScheduleItem,
} from "../../model/types";
import {
  MS_HOUR,
  MS_MINUTE,
  episodeOf,
  filmIdOf,
  filmOf,
  flat,
  noFilms,
  noWeights,
  seedStartingAt,
  seriesIdOf,
  testSettings,
} from "../../testing/schedulerSupport";
import { WalkGroup, curatedRuns, walkGroups } from "../curatedWalk";
import { groupId, groupRulesOf, type GroupRules } from "../groupRules";
import type { Run } from "../runs";
import { slotMs } from "../timeline";

// Ported from CuratedWalkTest.kt.

function settings(
  o: {
    alignToGrid?: boolean;
    repeatGapMs?: bigint;
    pairUpToMs?: bigint;
  } = {},
): SchedulerSettings {
  return testSettings({
    orderingMode: "curated",
    alignToGrid: o.alignToGrid ?? false,
    repeatGapMs: o.repeatGapMs ?? 3n * MS_HOUR,
    pairUpToMs: o.pairUpToMs ?? 35n * MS_MINUTE,
  });
}

function walk(
  pool: readonly ScheduleItem[],
  seedN = 1n,
  o: {
    settings?: SchedulerSettings;
    films?: FilmCollections;
    weights?: TitleWeights;
  } = {},
): readonly Run[] {
  return curatedRuns(
    pool,
    seedN,
    groupRulesOf(o.films ?? noFilms(), o.weights ?? noWeights()),
    o.settings ?? settings(),
  );
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

function bigPool(): ScheduleItem[] {
  return [
    ...range(1, 10).flatMap((s) =>
      range(1, 20).map((it) => episodeOf(s, it, 22)),
    ),
    ...range(1, 20).map((it) => filmOf(it, 100)),
  ];
}

function weightsOf(entries: [CanonicalId, number][]): TitleWeights {
  return titleWeightsOf(new Map(entries));
}

// A group airs again before the gap only when no other group with items left was ready.
function assertNoEarlyRepeat(
  runs: readonly Run[],
  groups: GroupRules,
  s: SchedulerSettings,
  label: string,
): void {
  const gap = (s.curated as { repeatGapMs: bigint }).repeatGapMs;
  const left = new Map<CanonicalId, number>();
  for (const r of runs) {
    for (const item of r.items) {
      left.set(
        groupId(groups, item),
        (left.get(groupId(groups, item)) ?? 0) + 1,
      );
    }
  }
  const last = new Map<CanonicalId, bigint>();
  let clock = 0n;
  for (const r of runs) {
    const group = groupId(groups, r.items[0]);
    const earlier = last.get(group);
    if (earlier !== undefined && clock - earlier < gap) {
      for (const [other, count] of left) {
        if (other === group || count === 0) continue;
        const seen = last.get(other);
        const waiting = seen !== undefined && clock - seen < gap;
        expect([`${label}: ${other} was ready at ${clock}`, waiting]).toEqual([
          `${label}: ${other} was ready at ${clock}`,
          true,
        ]);
      }
    }
    last.set(group, clock);
    left.set(group, (left.get(group) as number) - r.items.length);
    clock += slotMs(s, r);
  }
}

describe("CuratedWalk", () => {
  it("itIsAPermutationOfThePool", () => {
    const pool = bigPool();
    const runs = walk(pool);
    const ids = flat(runs).map((it) => it.id as string);
    expect(ids.length).toBe(pool.length);
    expect([...ids].sort()).toEqual(pool.map((it) => it.id as string).sort());
  });

  it("itIsAPureFunctionOfPoolSeedMapAndWeights", () => {
    const pool = bigPool();
    const weights = weightsOf([
      [seriesIdOf(2), 3],
      [filmIdOf(4), 2],
    ]);
    const films = FilmCollections.of(
      new Map([
        [filmIdOf(1), filmIdOf(100)],
        [filmIdOf(2), filmIdOf(100)],
      ]),
    );
    const first = walk(pool, 9n, { films, weights });
    expect(walk([...pool].reverse(), 9n, { films, weights })).toEqual(first);
    expect(walk(pool, 9n, { films, weights })).toEqual(first);
    expect(walk(pool, 10n, { films, weights })).not.toEqual(first);
    expect(walk(pool, 9n, { films, weights: noWeights() })).not.toEqual(first);
  });

  it("shortEpisodesAirInPairsInEpisodeOrder", () => {
    const pool = range(1, 4).map((it) => episodeOf(1, it, 22));
    const seed = seedStartingAt(seriesIdOf(1), 4, 0);
    const runs = walk(pool, seed);
    expect(runs.map((it) => it.items.length)).toEqual([2, 2]);
    expect(flat(runs).map((it) => it.id)).toEqual(pool.map((it) => it.id));
    // A queue that starts at the third episode plays it, the fourth, then the first and the second.
    const rotated = flat(walk(pool, seedStartingAt(seriesIdOf(1), 4, 2))).map(
      (it) => it.episodeNumber,
    );
    expect(rotated).toEqual([3, 4, 1, 2]);
  });

  it("longEpisodesAndFilmsAirAlone", () => {
    const pool = [
      ...range(1, 4).map((it) => episodeOf(1, it, 40)),
      ...range(1, 3).map((it) => filmOf(it, 20)),
    ];
    const runs = walk(pool);
    expect(runs.map((it) => it.items.length)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  it("aPairNeedsBothEpisodesShort", () => {
    const pool = [
      episodeOf(1, 1, 22),
      episodeOf(1, 2, 40),
      episodeOf(1, 3, 22),
      episodeOf(1, 4, 22),
    ];
    const runs = walk(pool, seedStartingAt(seriesIdOf(1), 4, 0));
    // 22 + 40: no pair, the first airs alone. 40 + 22: no pair. 22 + 22: a pair.
    expect(runs.map((it) => it.items.length)).toEqual([1, 1, 2]);
    // Exactly the limit pairs: both runtimes are at most pairUpToMs.
    const edge = [episodeOf(1, 1, 35), episodeOf(1, 2, 35)];
    expect(
      walk(edge, seedStartingAt(seriesIdOf(1), 2, 0)).map(
        (it) => it.items.length,
      ),
    ).toEqual([2]);
  });

  it("noGroupRepeatsWithinThreeHoursWhenOthersCan", () => {
    const pool = bigPool();
    const groups = groupRulesOf(noFilms(), noWeights());
    for (let seed = 1n; seed <= 50n; seed++) {
      const runs = walk(pool, seed, {
        settings: settings({ alignToGrid: true }),
      });
      assertNoEarlyRepeat(
        runs,
        groups,
        settings({ alignToGrid: true }),
        `seed ${seed}`,
      );
    }
  });

  it("aFranchiseIsOneGroup", () => {
    const films = range(1, 3).map((it) => ({ ...filmOf(it, 100, 1990 + it) }));
    const others = range(4, 20).map((it) => filmOf(it, 100));
    const map = FilmCollections.of(
      new Map(films.map((it) => [it.id, filmIdOf(100)])),
    );
    const pool = [...films, ...others];
    const groups = groupRulesOf(map, noWeights());
    const filmIds = new Set(films.map((it) => it.id));
    for (let seed = 1n; seed <= 20n; seed++) {
      const runs = walk(pool, seed, { films: map });
      assertNoEarlyRepeat(runs, groups, settings(), `seed ${seed}`);
      // The franchise plays in release order, from a rotated start.
      const order = flat(runs)
        .filter((it) => filmIds.has(it.id))
        .map((it) => it.productionYear);
      const rotations = [
        [1991, 1992, 1993],
        [1992, 1993, 1991],
        [1993, 1991, 1992],
      ];
      expect([
        `seed ${seed}: ${order}`,
        rotations.some((it) => JSON.stringify(it) === JSON.stringify(order)),
      ]).toEqual([`seed ${seed}: ${order}`, true]);
    }
  });

  it("aPoolShorterThanTheGapRelaxesToTheLongestGap", () => {
    const pool = [
      ...range(1, 3).map((it) => episodeOf(1, it, 40)),
      ...range(1, 3).map((it) => episodeOf(2, it, 40)),
    ];
    for (let seed = 1n; seed <= 10n; seed++) {
      const groups = walk(pool, seed).map((it) => it.items[0].seriesId);
      expect(groups.length).toBe(6);
      for (let i = 1; i < groups.length; i++) {
        expect([`seed ${seed}`, groups[i - 1] !== groups[i]]).toEqual([
          `seed ${seed}`,
          true,
        ]);
      }
    }
  });

  it("aSingleGroupPlaysStraightThrough", () => {
    const pool = range(1, 5).map((it) => episodeOf(1, it, 50));
    const runs = walk(pool, seedStartingAt(seriesIdOf(1), 5, 0));
    expect(flat(runs).map((it) => it.id)).toEqual(pool.map((it) => it.id));
    expect(runs.length).toBe(5);
  });

  it("heavierWeightsGetMoreAirtimeEarly", () => {
    const pool = [
      ...range(1, 30).map((it) => episodeOf(1, it, 40)),
      ...range(1, 30).map((it) => episodeOf(2, it, 40)),
    ];
    const weights = weightsOf([[seriesIdOf(1), 3]]);
    const always = settings({ repeatGapMs: 0n });
    for (let seed = 1n; seed <= 20n; seed++) {
      const first = walk(pool, seed, { settings: always, weights })
        .slice(0, 20)
        .map((it) => it.items[0].seriesId);
      const heavy = first.filter((it) => it === seriesIdOf(1)).length;
      const light = first.filter((it) => it === seriesIdOf(2)).length;
      expect([`seed ${seed}: ${heavy} vs ${light}`, heavy > light + 4]).toEqual(
        [`seed ${seed}: ${heavy} vs ${light}`, true],
      );
    }
  });

  it("weightOneEverywhereIsTheFileOnlyReading", () => {
    const pool = bigPool();
    const plain = walk(pool, 3n);
    const ones = titleWeightsOf(
      new Map(pool.map((it) => [(it.seriesId ?? it.id) as CanonicalId, 1])),
    );
    expect(walk(pool, 3n, { weights: ones })).toEqual(plain);
    expect(walk(pool, 3n, { weights: titleWeightsOf(new Map()) })).toEqual(
      plain,
    );
  });

  it("theTunablesAreRead", () => {
    const pool = bigPool();
    const standard = walk(pool, 5n);
    // The gap binds when a heavy title would otherwise come straight back.
    const two = [1, 2].flatMap((s) =>
      range(1, 30).map((it) => episodeOf(s, it, 40)),
    );
    const heavy = weightsOf([[seriesIdOf(1), 3]]);
    expect(walk(two, 5n, { weights: heavy })).not.toEqual(
      walk(two, 5n, {
        settings: settings({ repeatGapMs: 0n }),
        weights: heavy,
      }),
    );
    expect(standard).not.toEqual(
      walk(pool, 5n, { settings: settings({ pairUpToMs: 10n * MS_MINUTE }) }),
    );
    // 40-minute episodes pair when the limit allows them, and stay alone under the default.
    const forty = range(1, 4).map((it) => episodeOf(1, it, 40));
    expect(walk(forty).map((it) => it.items.length)).toEqual([1, 1, 1, 1]);
    expect(
      walk(forty, 1n, {
        settings: settings({ pairUpToMs: 40n * MS_MINUTE }),
      }).map((it) => it.items.length),
    ).toEqual([2, 2]);
  });

  it("theWorkedExampleOfTheFormat", () => {
    // Keys modulo 5400000 of 0, 100, 200 and 300 give the starting passes 0, 600, 1200 and 1800.
    const a = range(1, 4).map((it) => episodeOf(1, it, 22));
    const b = range(1, 2).map((it) => episodeOf(2, it, 45));
    const c = range(1, 2).map((it) => filmOf(it, 100));
    const d = [filmOf(9, 90)];
    const groups = [
      new WalkGroup(seriesIdOf(1), 0n, a, 1, true),
      new WalkGroup(seriesIdOf(2), 100n, b, 1, true),
      new WalkGroup(filmIdOf(100), 200n, c, 1, false),
      new WalkGroup(filmIdOf(9), 300n, d, 1, false),
    ];
    const runs = walkGroups(
      groups,
      settings({ alignToGrid: true, pairUpToMs: 35n * MS_MINUTE }),
    );
    const names = runs.map((r) =>
      r.items
        .map((it) => {
          if (it.id === d[0].id) return "d";
          const lists = [a, b, c];
          const at = lists.findIndex((g) => g.some((x) => x.id === it.id));
          return "abc"[at] + (lists[at].findIndex((x) => x.id === it.id) + 1);
        })
        .join(" "),
    );
    expect(names).toEqual(["a1 a2", "b1", "c1", "d", "a3 a4", "b2", "c2"]);
  });

  it("aGroupIsReadyAtExactlyTheGap", () => {
    // P (weight 3) has the smaller pass after its first run, and its run was exactly one gap ago: it goes again.
    const p = range(1, 2).map((it) => episodeOf(1, it, 60));
    const q = range(1, 2).map((it) => episodeOf(2, it, 60));
    const heavy = new WalkGroup(seriesIdOf(1), 0n, p, 3, true);
    const light = new WalkGroup(seriesIdOf(2), 5_000_000n, q, 1, true);
    const groups = [heavy, light];
    const seriesNumber = (r: Run) =>
      parseInt((r.items[0].seriesId as string).slice(0, 16), 16);
    const runs = walkGroups(groups, settings({ repeatGapMs: 60n * MS_MINUTE }));
    expect(runs.map(seriesNumber)).toEqual([1, 1, 2, 2]);
    // One millisecond more, and P has to wait for Q.
    const later = walkGroups(
      groups,
      settings({ repeatGapMs: 60n * MS_MINUTE + 1n }),
    );
    expect(later.map(seriesNumber)).toEqual([1, 2, 1, 2]);
  });
});
