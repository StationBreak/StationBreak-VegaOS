// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  canonicalId,
  scheduleItemGroupId,
  type CanonicalId,
  type ScheduleItem,
} from "../../model/types";
import { splitmix64 } from "../../primitives/splitmix64";
import { MS_MINUTE } from "../../testing/schedulerSupport";
import { SeededGen, forAllCases } from "../../testing/seededGen";
import {
  chronological,
  chronologicalKey,
  orderingGroups,
  randomInOrderTurns,
  shuffle,
} from "../orderings";

// Ported from OrderingPropertyTest.kt. Property tests (spec 08, Unit 2) on 1,000 generated cases each, from a
// deterministic generator on `splitmix64`. A failure reports its seed.

/** A generated pool, with the channel seed, the epoch seed and the run length it is ordered with. */
interface Case {
  readonly pool: ScheduleItem[];
  readonly seed: bigint;
  readonly seedN: bigint;
  readonly blockLength: number;
}

const MAX_POOL = 12;
const MAX_BLOCK = 4;
const SERIES = 3;
const MOVIE_PERCENT = 40;
const DATE_KINDS = 3;
const NO_SERIES_PERCENT = 15;
const NO_NUMBER_PERCENT = 10;
const SEASONS = 3;
const EPISODES = 4;
const MIN_RUNTIME = 5;
const MAX_RUNTIME = 120;
const PREMIERES = ["2019-12-25", "2020-01-01", "2020-01-02", "2020-01-08"];
const YEARS = [987, 2019, 2020];

/**
 * Items with few dates, series and seasons, so that ties on every part of the chronological key happen often. Movies
 * and episodes, dated by premiere or by production year or not at all, and an episode may have no series, season or
 * number.
 */
function pool(gen: SeededGen, size: number): ScheduleItem[] {
  const series: CanonicalId[] = [];
  for (let index = 0; index < SERIES; index++) {
    series.push(canonicalId(gen.hexId()));
  }
  const seen = new Set<string>();
  const items: ScheduleItem[] = [];
  while (items.length < size) {
    const id = canonicalId(gen.hexId());
    if (seen.has(id)) continue;
    seen.add(id);
    items.push(item(gen, id, series));
  }
  return items;
}

function item(
  gen: SeededGen,
  id: CanonicalId,
  series: readonly CanonicalId[],
): ScheduleItem {
  const movie = gen.chance(MOVIE_PERCENT);
  const dateKind = gen.nextInt(DATE_KINDS);
  const runtimeMs = MS_MINUTE * BigInt(gen.nextIntIn(MIN_RUNTIME, MAX_RUNTIME));
  const premiereDate = dateKind === 0 ? gen.pick(PREMIERES) : null;
  const productionYear = dateKind === 1 ? gen.pick(YEARS) : null;
  const seriesId =
    movie || gen.chance(NO_SERIES_PERCENT) ? null : gen.pick(series);
  const seasonNumber =
    movie || gen.chance(NO_NUMBER_PERCENT) ? null : gen.nextInt(SEASONS);
  const episodeNumber =
    movie || gen.chance(NO_NUMBER_PERCENT) ? null : gen.nextIntIn(1, EPISODES);
  return {
    id,
    kind: movie ? "Movie" : "Episode",
    runtimeMs,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate,
    productionYear,
    seriesId,
    seasonNumber,
    episodeNumber,
  };
}

function makeCase(gen: SeededGen): Case {
  const seed = gen.nextULong();
  const items = pool(gen, gen.nextIntIn(0, MAX_POOL));
  const seedN = splitmix64(gen.nextULong());
  return { pool: items, seed, seedN, blockLength: gen.nextIntIn(1, MAX_BLOCK) };
}

function ids(items: readonly ScheduleItem[]): string[] {
  return items.map((it) => it.id);
}

function without(
  items: readonly ScheduleItem[],
  element: ScheduleItem,
): ScheduleItem[] {
  return items.filter((it) => it.id !== element.id);
}

describe("OrderingProperty", () => {
  it("theGeneratorIsDeterministicAndVaried", () => {
    const a = new SeededGen(7n);
    const b = new SeededGen(7n);
    expect(Array.from({ length: 5 }, () => a.nextULong())).toEqual(
      Array.from({ length: 5 }, () => b.nextULong()),
    );
    expect(new SeededGen(7n).nextULong()).toBe(splitmix64(7n));
    expect(new SeededGen(1n).hexId().length).toBe(32);
    const sizes = new Set<number>();
    for (let seed = 0n; seed <= 50n; seed++) {
      sizes.add(makeCase(new SeededGen(seed)).pool.length);
    }
    expect([`pool sizes are varied: ${[...sizes]}`, sizes.size > 5]).toEqual([
      `pool sizes are varied: ${[...sizes]}`,
      true,
    ]);
  });

  it("removingAnItemLeavesTheOthersInTheSameShuffleOrder", () => {
    forAllCases("shuffle removal", 0x5348n, 1000, (gen) => {
      const c = makeCase(gen);
      const full = shuffle(c.pool, c.seedN);
      for (const removed of c.pool) {
        const rest = shuffle(without(c.pool, removed), c.seedN);
        expect([`removed ${removed.id}`, ids(rest)]).toEqual([
          `removed ${removed.id}`,
          ids(without(full, removed)),
        ]);
      }
    });
  });

  it("theOrderOfEveryModeDoesNotDependOnTheOrderThePoolIsGivenIn", () => {
    forAllCases("input order", 0x494en, 1000, (gen) => {
      const c = makeCase(gen);
      const reversed = [...c.pool].reverse();
      expect(ids(shuffle(reversed, c.seedN))).toEqual(
        ids(shuffle(c.pool, c.seedN)),
      );
      expect(ids(chronological(reversed))).toEqual(ids(chronological(c.pool)));
      expect(
        randomInOrderTurns(reversed, c.seed, c.blockLength).map(ids),
      ).toEqual(randomInOrderTurns(c.pool, c.seed, c.blockLength).map(ids));
    });
  });

  it("anInsertionIntoAChronologicalPoolIsAStableSort", () => {
    forAllCases("chronological insertion", 0x4348n, 1000, (gen) => {
      const c = makeCase(gen);
      if (c.pool.length === 0) return;
      const inserted = c.pool[c.pool.length - 1];
      const before = without(c.pool, inserted);
      const orderWith = ids(chronological(c.pool));
      // The others keep their relative order, so the new item lands exactly where the key puts it ...
      expect(orderWith.filter((it) => it !== inserted.id)).toEqual(
        ids(chronological(before)),
      );
      // ... and it sits after every item whose key is smaller and before every item whose key is larger.
      const position = orderWith.indexOf(inserted.id);
      orderWith.forEach((id, index) => {
        const other = c.pool.find((it) => it.id === id) as ScheduleItem;
        if (other === inserted) return;
        const expected = chronologicalKey(other, inserted) < 0;
        expect([
          `${other.id} against ${inserted.id}`,
          index < position,
        ]).toEqual([`${other.id} against ${inserted.id}`, expected]);
      });
    });
  });

  it("chronologicalOrderIsSortedByTheKey", () => {
    forAllCases("chronological sorted", 0x4353n, 1000, (gen) => {
      const c = makeCase(gen);
      const order = chronological(c.pool);
      for (let index = 1; index < order.length; index++) {
        expect(chronologicalKey(order[index - 1], order[index])).toBeLessThan(
          0,
        );
      }
    });
  });

  it("removingTheLastItemOfAGroupLeavesTheOthersInTheSameRandomInOrderOrder", () => {
    forAllCases("randomInOrder removal", 0x5249n, 1000, (gen) => {
      const c = makeCase(gen);
      const full = randomInOrderTurns(c.pool, c.seed, c.blockLength);
      const groups = orderingGroups(c.pool, c.seed);
      for (const removed of groups.map((it) => it.items[it.items.length - 1])) {
        const rest = randomInOrderTurns(
          without(c.pool, removed),
          c.seed,
          c.blockLength,
        );
        // The order of the items, and the turns: drop the item from its turn, and a turn left empty.
        expect([`removed ${removed.id}`, ids(rest.flat())]).toEqual([
          `removed ${removed.id}`,
          ids(without(full.flat(), removed)),
        ]);
        const expectedTurns = full
          .map((turn) => ids(without(turn, removed)))
          .filter((it) => it.length > 0);
        expect([`turns after removing ${removed.id}`, rest.map(ids)]).toEqual([
          `turns after removing ${removed.id}`,
          expectedTurns,
        ]);
      }
    });
  });

  it("removingAWholeGroupLeavesEveryOtherGroupsTurnsUnchanged", () => {
    forAllCases("randomInOrder group removal", 0x47524fn, 1000, (gen) => {
      const c = makeCase(gen);
      const full = randomInOrderTurns(c.pool, c.seed, c.blockLength);
      for (const group of orderingGroups(c.pool, c.seed)) {
        const rest = c.pool.filter(
          (it) => scheduleItemGroupId(it) !== group.groupId,
        );
        const turns = randomInOrderTurns(rest, c.seed, c.blockLength);
        const expected = full
          .filter((it) => scheduleItemGroupId(it[0]) !== group.groupId)
          .map(ids);
        expect([`removed group ${group.groupId}`, turns.map(ids)]).toEqual([
          `removed group ${group.groupId}`,
          expected,
        ]);
      }
    });
  });

  it("removingAnyItemKeepsTheGroupsAndEachGroupsItemsInOrder", () => {
    forAllCases("randomInOrder groups", 0x4752n, 1000, (gen) => {
      const c = makeCase(gen);
      const groups = orderingGroups(c.pool, c.seed);
      for (const removed of c.pool) {
        const rest = orderingGroups(without(c.pool, removed), c.seed);
        const expected = groups
          .map(
            (it) =>
              [it.groupId as string, ids(without(it.items, removed))] as const,
          )
          .filter((it) => it[1].length > 0);
        expect([
          `removed ${removed.id}`,
          rest.map((it) => [it.groupId, ids(it.items)]),
        ]).toEqual([
          `removed ${removed.id}`,
          expected.map((it) => [it[0], it[1]]),
        ]);
      }
    });
  });
});
