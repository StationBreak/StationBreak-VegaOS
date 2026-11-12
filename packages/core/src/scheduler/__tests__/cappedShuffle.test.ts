// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { Caps } from "../../model/schedule";
import {
  FilmCollections,
  canonicalId,
  type CanonicalId,
  type ScheduleItem,
} from "../../model/types";
import {
  MS_MINUTE,
  noGroups,
  noWeights,
  testSettings,
} from "../../testing/schedulerSupport";
import { SeededGen, forAllCases } from "../../testing/seededGen";
import {
  groupCap,
  groupId,
  groupRulesOf,
  type GroupRules,
} from "../groupRules";
import { shuffle } from "../orderings";
import { cappedShuffle } from "../playOrders";
import { cycle, form } from "../runs";

// Ported from CappedShuffleTest.kt.

const REMOVALS = 60;

/** A seeded pool: some series, some single films, and some films in collections. */
interface Pool {
  readonly items: ScheduleItem[];
  readonly rules: GroupRules;
}

function film(id: CanonicalId): ScheduleItem {
  return {
    id,
    kind: "Movie",
    runtimeMs: 30n * MS_MINUTE,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: null,
    seriesId: null,
    seasonNumber: null,
    episodeNumber: null,
  };
}

function episode(
  id: CanonicalId,
  series: CanonicalId,
  number: number,
): ScheduleItem {
  return {
    ...film(id),
    kind: "Episode",
    seriesId: series,
    seasonNumber: 1,
    episodeNumber: number,
  };
}

function id(gen: SeededGen): CanonicalId {
  return canonicalId(gen.hexId());
}

function series(gen: SeededGen, episodes: number): ScheduleItem[] {
  const show = id(gen);
  const out: ScheduleItem[] = [];
  for (let number = 1; number <= episodes; number++) {
    out.push(episode(id(gen), show, number));
  }
  return out;
}

function films(gen: SeededGen, count: number): ScheduleItem[] {
  const out: ScheduleItem[] = [];
  for (let index = 1; index <= count; index++) out.push(film(id(gen)));
  return out;
}

function pool(gen: SeededGen): Pool {
  const items: ScheduleItem[] = [];
  const seriesCount = gen.nextIntIn(0, 6);
  for (let s = 0; s < seriesCount; s++) {
    items.push(...series(gen, gen.nextIntIn(1, 12)));
  }
  items.push(...films(gen, gen.nextIntIn(0, 6)));
  const map = new Map<CanonicalId, CanonicalId>();
  const collectionCount = gen.nextIntIn(0, 3);
  for (let c = 0; c < collectionCount; c++) {
    const collection = id(gen);
    for (const member of films(gen, gen.nextIntIn(1, 5))) {
      items.push(member);
      map.set(member.id, collection);
    }
  }
  return {
    items,
    rules: groupRulesOf(FilmCollections.of(map), noWeights()),
  };
}

function capsOf(gen: SeededGen): Caps {
  return { series: gen.nextIntIn(1, 5), film: gen.nextIntIn(1, 3) };
}

function byId(a: ScheduleItem, b: ScheduleItem): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The plain walk, the oracle: the first item in shuffle order whose group may go on, else the first item. */
function plainWalk(
  items: readonly ScheduleItem[],
  seedN: bigint,
  caps: Caps,
  rules: GroupRules,
): ScheduleItem[] {
  const left = [...shuffle(items, seedN)];
  const out: ScheduleItem[] = [];
  let last: CanonicalId | null = null;
  let run = 0;
  while (left.length > 0) {
    const legal = left.findIndex(
      (it) => groupId(rules, it) !== last || run < groupCap(rules, it, caps),
    );
    const [pick] = left.splice(Math.max(legal, 0), 1);
    run = groupId(rules, pick) === last ? run + 1 : 1;
    last = groupId(rules, pick);
    out.push(pick);
  }
  return out;
}

/** The lengths of the runs of one group in `order`. */
function runLengths(
  order: readonly ScheduleItem[],
  rules: GroupRules,
): number[] {
  const lengths: number[] = [];
  order.forEach((item, index) => {
    if (
      index > 0 &&
      groupId(rules, order[index - 1]) === groupId(rules, item)
    ) {
      lengths[lengths.length - 1]++;
    } else {
      lengths.push(1);
    }
  });
  return lengths;
}

function longestRun(order: readonly ScheduleItem[], rules: GroupRules): number {
  return Math.max(0, ...runLengths(order, rules));
}

/** The items of `after` (the order without `removed`) outside a longest common subsequence with `before`. */
function displaced(
  before: readonly ScheduleItem[],
  after: readonly ScheduleItem[],
  removed: ScheduleItem,
): number {
  // Both are permutations of the same items, so the longest common subsequence is the longest increasing run of
  // positions in `before`, read in the order of `after`.
  const position = new Map<CanonicalId, number>();
  before
    .filter((it) => it !== removed)
    .forEach((item, index) => position.set(item.id, index));
  const tails: number[] = [];
  for (const item of after) {
    const at = position.get(item.id) as number;
    // The first slot whose tail is not below `at`.
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (tails[mid] < at) low = mid + 1;
      else high = mid;
    }
    if (low === tails.length) tails.push(at);
    else tails[low] = at;
  }
  return after.length - tails.length;
}

type Walk = (
  items: readonly ScheduleItem[],
  seedN: bigint,
  caps: Caps,
  rules: GroupRules,
) => readonly ScheduleItem[];

/** The most items `walk` displaces over `REMOVALS` removals of one item, with caps 3 and 1 and no collections. */
function worstDisplacement(
  items: readonly ScheduleItem[],
  seedN: bigint,
  removalSeed: bigint,
  walk: Walk,
): number {
  const gen = new SeededGen(removalSeed);
  const before = walk(items, seedN, { series: 3, film: 1 }, noGroups());
  let worst = 0;
  for (let index = 0; index < REMOVALS; index++) {
    const removed = gen.pick(items);
    worst = Math.max(
      worst,
      displaced(
        before,
        walk(
          items.filter((it) => it !== removed),
          seedN,
          { series: 3, film: 1 },
          noGroups(),
        ),
        removed,
      ),
    );
  }
  return worst;
}

describe("CappedShuffle", () => {
  it("withoutCapsItIsExactlyTheV1Shuffle", () => {
    forAllCases("no caps is v1", 0x9001n, 100, (gen) => {
      const built = pool(gen);
      const seedN = gen.nextULong();
      const block = gen.nextIntIn(1, 4);
      const settings = testSettings({
        orderingMode: "shuffle",
        seed: gen.nextULong(),
        blockLength: block,
      });

      expect(cycle(settings, built.items, seedN, built.rules)).toEqual(
        form(shuffle(built.items, seedN), block),
      );
    });
  });

  it("withCapsTheRunsAreTheCappedShuffleCutIntoBlocks", () => {
    forAllCases("caps cut the capped shuffle", 0x9002n, 100, (gen) => {
      const built = pool(gen);
      const seedN = gen.nextULong();
      const block = gen.nextIntIn(1, 4);
      const caps = capsOf(gen);
      const settings = testSettings({
        orderingMode: "shuffle",
        seed: gen.nextULong(),
        blockLength: block,
        caps,
      });

      expect(cycle(settings, built.items, seedN, built.rules)).toEqual(
        form(cappedShuffle(built.items, seedN, caps, built.rules), block),
      );
    });
  });

  it("itIsAPermutationAndAPureFunctionOfPoolSeedAndCaps", () => {
    forAllCases("a pure permutation", 0x9003n, 50, (gen) => {
      const built = pool(gen);
      const seedN = gen.nextULong();
      const caps = capsOf(gen);
      const order = cappedShuffle(built.items, seedN, caps, built.rules);

      expect([...order].sort(byId)).toEqual([...built.items].sort(byId));
      expect(
        cappedShuffle([...built.items].reverse(), seedN, caps, built.rules),
      ).toEqual(order);
      expect(
        cappedShuffle(
          shuffle(built.items, gen.nextULong()),
          seedN,
          caps,
          built.rules,
        ),
      ).toEqual(order);
    });
  });

  it("withinAGroupTheOrderIsTheV1Shuffles", () => {
    forAllCases("in-group order is v1", 0x9004n, 300, (gen) => {
      const built = pool(gen);
      const seedN = gen.nextULong();
      const order = cappedShuffle(built.items, seedN, capsOf(gen), built.rules);
      const v1 = shuffle(built.items, seedN);

      const grouped = (items: readonly ScheduleItem[]) => {
        const map = new Map<CanonicalId, ScheduleItem[]>();
        for (const item of items) {
          const key = groupId(built.rules, item);
          const held = map.get(key);
          if (held === undefined) map.set(key, [item]);
          else held.push(item);
        }
        return map;
      };
      expect(grouped(order)).toEqual(grouped(v1));
    });
  });

  it("theCapHoldsWheneverAnotherGroupHasItemsLeft", () => {
    forAllCases("the cap holds", 0x9005n, 1000, (gen) => {
      const built = pool(gen);
      const rules = built.rules;
      const caps = capsOf(gen);
      const order = cappedShuffle(built.items, gen.nextULong(), caps, rules);

      let run = 0;
      order.forEach((item, index) => {
        run =
          index > 0 && groupId(rules, order[index - 1]) === groupId(rules, item)
            ? run + 1
            : 1;
        if (run <= groupCap(rules, item, caps)) return;
        const rest = order.slice(index);
        expect([
          `position ${index} runs past its cap`,
          rest.every((it) => groupId(rules, it) === groupId(rules, item)),
        ]).toEqual([`position ${index} runs past its cap`, true]);
      });
    });
  });

  it("aBalancedPoolMatchesThePlainWalkOnTheseSeeds", () => {
    // Equality is not an invariant: a small leftover can become tight near the end. These seeds happen to match.
    forAllCases("balanced is plain", 0x9006n, 20, (gen) => {
      const items: ScheduleItem[] = [];
      for (let s = 1; s <= 20; s++) items.push(...series(gen, 10));
      items.push(...films(gen, 40));
      const seedN = gen.nextULong();

      expect(
        cappedShuffle(items, seedN, { series: 3, film: 1 }, noGroups()),
      ).toEqual(plainWalk(items, seedN, { series: 3, film: 1 }, noGroups()));
    });
  });

  it("aSingleGroupPlaysStraightThrough", () => {
    const gen = new SeededGen(0x9007n);
    const episodes = series(gen, 20);

    const order = cappedShuffle(
      episodes,
      11n,
      { series: 3, film: 1 },
      noGroups(),
    );

    expect(order).toEqual(shuffle(episodes, 11n));
  });

  it("aDominantGroupsForcedRunIsTheLowerBound", () => {
    const gen = new SeededGen(0x9008n);
    const items = [...series(gen, 100), ...films(gen, 10)];
    // d - cap * m = 100 - 3 * 10.
    for (let seedN = 1n; seedN <= 50n; seedN++) {
      const order = cappedShuffle(
        items,
        seedN,
        { series: 3, film: 1 },
        noGroups(),
      );

      expect([`seed ${seedN}`, longestRun(order, noGroups())]).toEqual([
        `seed ${seedN}`,
        70,
      ]);
      const lengths = runLengths(order, noGroups());
      expect([`seed ${seedN}`, lengths[lengths.length - 1]]).toEqual([
        `seed ${seedN}`,
        70,
      ]);
    }
  });

  it("clumpedFilmsAtTheFrontOfTheShuffleAreStillSpaced", () => {
    // Search the film IDs until the version 1 shuffle puts at least 4 of the 10 films in its first 8 slots (about
    // 1 pool in 470). The plain walk then uses them up back to back, and the forced run at the end grows past the
    // bound.
    const seedN = 5n;
    const episodes = series(new SeededGen(0x9009n), 100);
    let items: ScheduleItem[] | null = null;
    for (let it = 0n; it < 10_000n; it++) {
      const candidate = [
        ...episodes,
        ...films(new SeededGen(0x9109n + it), 10),
      ];
      const front = shuffle(candidate, seedN).slice(0, 8);
      if (front.filter((x) => x.seriesId === null).length >= 4) {
        items = candidate;
        break;
      }
    }
    expect(items).not.toBeNull();
    const found = items as ScheduleItem[];

    const plain = longestRun(
      plainWalk(found, seedN, { series: 3, film: 1 }, noGroups()),
      noGroups(),
    );
    expect(plain).toBeGreaterThan(70);
    expect(
      longestRun(
        cappedShuffle(found, seedN, { series: 3, film: 1 }, noGroups()),
        noGroups(),
      ),
    ).toBe(70);
  });

  it("anAlmostBalancedPoolEndsWithoutAForcedTail", () => {
    forAllCases("almost balanced", 0x900an, 50, (gen) => {
      // 30 <= 3 * (10 + 1): the caps can be kept to the end.
      const items = [...series(gen, 30), ...films(gen, 10)];

      expect(
        longestRun(
          cappedShuffle(
            items,
            gen.nextULong(),
            { series: 3, film: 1 },
            noGroups(),
          ),
          noGroups(),
        ),
      ).toBeLessThanOrEqual(3);
    });
  });

  it("theFormatsWorkedExample", () => {
    // docs/rules-format.md, The capped shuffle: show A of five (cap 2) and the films f and g, which the version 1
    // shuffle puts in the order f A g A A A A.
    const gen = new SeededGen(0x900bn);
    const episodes = series(gen, 5);
    const f = film(id(gen));
    const g = film(id(gen));
    const items = [...episodes, f, g];
    let seedN = 1n;
    for (; seedN <= 10_000n; seedN++) {
      const shuffled = shuffle(items, seedN);
      if (shuffled[0] === f && shuffled[2] === g) break;
    }
    const a = shuffle(episodes, seedN);

    expect(plainWalk(items, seedN, { series: 2, film: 1 }, noGroups())).toEqual(
      [f, a[0], g, a[1], a[2], a[3], a[4]],
    );
    expect(
      cappedShuffle(items, seedN, { series: 2, film: 1 }, noGroups()),
    ).toEqual([a[0], f, a[1], a[2], g, a[3], a[4]]);
  });

  it("removingOneItemDisplacesFewOthers", () => {
    const balanced = new SeededGen(0x900cn);
    const balancedItems: ScheduleItem[] = [];
    for (let s = 1; s <= 20; s++) balancedItems.push(...series(balanced, 10));
    balancedItems.push(...films(balanced, 40));
    const dominant = new SeededGen(0x900dn);
    const dominantItems = [...series(dominant, 100), ...films(dominant, 10)];

    const balancedWorst = worstDisplacement(
      balancedItems,
      21n,
      0x900en,
      cappedShuffle,
    );
    const dominantWorst = worstDisplacement(
      dominantItems,
      22n,
      0x900fn,
      cappedShuffle,
    );

    expect(balancedWorst).toBeLessThanOrEqual(1);
    expect(dominantWorst).toBeLessThanOrEqual(15);
  });
});
