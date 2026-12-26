// Ported from BestFitTest.kt.
// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId } from "../../model/types";
import type { CanonicalId, ScheduleItem } from "../../model/types";
import {
  MS_DAY,
  MS_MINUTE,
  idOf,
  testItem,
} from "../../testing/schedulerSupport";
import { KotlinRandom } from "../../synthetic/kotlinRandom";
import { bestFit, bestGroupedFit } from "../breaks";

/** A Kotlin `Long` of milliseconds is a plain number in this port: a minute, as the fits see it. */
const MINUTE_MS = Number(MS_MINUTE);

/** The Kotlin `Long.MAX_VALUE`, as the number closest to it. */
const LONG_MAX_VALUE = Number(9223372036854775807n);

/** The weight of an item, in milliseconds: the port's `it.runtimeMs`. */
function weightMs(item: ScheduleItem): number {
  return Number(item.runtimeMs);
}

/** Kotlin's `idAt(index)`: a canonical ID of 32 hex digits holding `index`. */
function idAt(index: number): CanonicalId {
  return canonicalId(index.toString(16).padStart(32, "0"));
}

/** `count` copies of `value`, as Kotlin's `List(count) { value }` / `IntArray(count) { value }`. */
function copies(count: number, value: number): number[] {
  return new Array<number>(count).fill(value);
}

/** Kotlin's `items(vararg minutes: Int)`: items whose runtimes are those minutes. */
function items(...minutes: number[]): ScheduleItem[] {
  return minutes.map((m, i) =>
    testItem(idAt(i + 1), { runtimeMs: BigInt(m) * MS_MINUTE }),
  );
}

/** Kotlin's `randomItem(gen, index, maxMs)`. */
function randomItem(
  gen: SeededGen,
  index: number,
  maxMs: number,
): ScheduleItem {
  return testItem(idAt(index), {
    runtimeMs: BigInt(gen.nextInt(1_000, maxMs)),
  });
}

/** The candidates at these positions, which the fits return. */
function of(positions: number[], candidates: ScheduleItem[]): ScheduleItem[] {
  return positions.map((it) => candidates[it]);
}

/** Kotlin's `fit(candidates, budgetMinutes)`. */
function fit(
  candidates: ScheduleItem[],
  budgetMinutes: number,
): ScheduleItem[] {
  return of(
    bestFit(candidates, budgetMinutes * MINUTE_MS, weightMs),
    candidates,
  );
}

/** Kotlin's `List<ScheduleItem>.minutes()`. */
function minutes(list: ScheduleItem[]): number[] {
  return list.map((it) => Number(it.runtimeMs / MS_MINUTE));
}

/** Kotlin's `grouped(candidates, groups, budgetMinutes)`. */
function grouped(
  candidates: ScheduleItem[],
  groups: Map<CanonicalId, CanonicalId>,
  budgetMinutes: number,
): ScheduleItem[] {
  const chosen = bestGroupedFit(
    candidates,
    (it) => groups.get(it.id)!,
    budgetMinutes * MINUTE_MS,
    weightMs,
  );
  return of(chosen, candidates);
}

/** Kotlin's `SeededGen`: deterministic draws over the port's `KotlinRandom`, as the Kotlin draws over `Random`. */
class SeededGen {
  private readonly random: KotlinRandom;

  constructor(seed: number) {
    this.random = new KotlinRandom(seed);
  }

  /** A value in `first..last` inclusive, as Kotlin's `nextInt(first..last)`. */
  nextInt(first: number, last: number): number {
    return first + this.random.nextInt(last - first + 1);
  }

  /** One of `items`, as Kotlin's `pick`. */
  pick<T>(items: readonly T[]): T {
    return items[this.random.nextInt(items.length)];
  }
}

/** Kotlin's `forAllCases`: runs `body` for `cases` draws from one generator seeded with `seed`. */
function forAllCases(
  name: string,
  seed: number,
  cases: number,
  body: (gen: SeededGen) => void,
): void {
  const gen = new SeededGen(seed);
  for (let i = 0; i < cases; i++) {
    try {
      body(gen);
    } catch (error) {
      throw new Error(`${name}: case ${i} failed (${String(error)})`);
    }
  }
}

test("itFillsExactlyWhenItCan", () => {
  expect(minutes(fit(items(7, 11, 4), 15))).toEqual([11, 4]);
});

test("tiesGoToTheEarlierSet", () => {
  const candidates = items(5, 5, 10);
  expect(fit(candidates, 10)).toEqual(candidates.slice(0, 2));
});

test("nothingFitsGivesEmpty", () => {
  expect(fit(items(20, 30), 10)).toEqual([]);
  expect(fit([], 10)).toEqual([]);
  expect(bestFit(items(1), 999, weightMs)).toEqual([]);
});

test("onlyTheFirst64CandidatesCount", () => {
  // 64 one-minute items, then a 5-minute one. With 65 minutes the 65th would give 60 + 5, but it is past the cap.
  expect(minutes(fit(items(...copies(64, 1), 5), 65))).toEqual(copies(64, 1));
  // Items over the budget are not in the pool, so they do not use up the cap: 64 ones follow ten 100s.
  const mixed = items(...copies(10, 100), ...copies(64, 1), 2);
  expect(fit(mixed, 66).length).toBe(64);
  expect(minutes(fit(mixed, 66))).toEqual(copies(64, 1));
});

test("weightsRoundUpAndTheBudgetRoundsDown", () => {
  const a = testItem(idAt(1), { runtimeMs: 1_001n });
  // 1.001 s weighs 2 s; a 1.999 s budget is 1 s.
  expect(bestFit([a], 1_999, weightMs)).toEqual([]);
  expect(bestFit([a], 2_000, weightMs)).toEqual([0]);
});

test("aWeightUnderOneSecondIsRejected", () => {
  expect(() => bestFit(items(1), MINUTE_MS, () => 999)).toThrow(RangeError);
  expect(() =>
    bestGroupedFit(
      items(1),
      (it) => it.id,
      MINUTE_MS,
      () => 0,
    ),
  ).toThrow(RangeError);
});

test("aBudgetOverADayCountsAsADayAndAHugeWeightDoesNotOverflow", () => {
  // 1440 minutes is the whole day; with two days of budget only one day counts, so the extra minute is left out.
  const c = items(1440, 1);
  expect(fit(c, 2 * 1440)).toEqual(c.slice(0, 1));
  expect(
    bestGroupedFit(c, (it) => it.id, Number(2n * MS_DAY), weightMs),
  ).toEqual([0]);
  expect(bestFit(items(1), Number(MS_DAY), () => LONG_MAX_VALUE)).toEqual([]);
  expect(
    bestGroupedFit(
      items(1),
      (it) => it.id,
      Number(MS_DAY),
      () => LONG_MAX_VALUE,
    ),
  ).toEqual([]);
});

test("theRealSumNeverExceedsTheBudget", () => {
  forAllCases("realSumWithinBudget", 0x5eed, 300, (gen) => {
    const count = gen.nextInt(1, 80);
    const candidates: ScheduleItem[] = [];
    for (let i = 1; i <= count; i++) {
      candidates.push(randomItem(gen, i, 3_600_000));
    }
    const budget = gen.nextInt(0, 4_000_000);
    const chosen = of(bestFit(candidates, budget, weightMs), candidates);
    expect(
      chosen.reduce((sum, it) => sum + it.runtimeMs, 0n) <= BigInt(budget),
    ).toBe(true);
    let at = -1;
    for (const c of chosen) {
      const next = candidates.indexOf(c);
      expect(next > at).toBe(true);
      at = next;
    }
    expect(of(bestFit(candidates, budget, weightMs), candidates)).toEqual(
      chosen,
    );
  });
});

test("groupedFitOnlyTakesPrefixes", () => {
  const c = items(10, 3, 4);
  const a = idOf("a");
  const b = idOf("b");
  const result = grouped(
    c,
    new Map([
      [c[0].id, a],
      [c[1].id, a],
      [c[2].id, b],
    ]),
    7,
  );
  expect(minutes(result)).toEqual([4]);
});

test("groupedFitChoosesAmongSeveralPrefixesOfOneGroup", () => {
  const c = items(4, 3, 5, 6);
  const a = idOf("a");
  const b = idOf("b");
  const result = grouped(
    c,
    new Map([
      [c[0].id, a],
      [c[1].id, a],
      [c[2].id, a],
      [c[3].id, b],
    ]),
    12,
  );
  expect(minutes(result)).toEqual([4, 3, 5]);
});

test("theCapOnlyCutsAGroupsTail", () => {
  const c = items(
    ...Array.from({ length: 100 }, (_unused, it) => 1 + (it % 3)),
  );
  const groupIds = [idOf("a"), idOf("b"), idOf("c")];
  const groups = new Map<CanonicalId, CanonicalId>();
  c.forEach((item, it) => groups.set(item.id, groupIds[it % 3]));
  const result = grouped(c, groups, 10_000);
  // The cap keeps the first 64 candidates; each group's kept items are a prefix of that group's candidates.
  expect(result).toEqual(c.slice(0, 64));
  for (const g of groupIds) {
    const all = c.filter((it) => groups.get(it.id) === g);
    const kept = result.filter((it) => groups.get(it.id) === g);
    expect(kept).toEqual(all.slice(0, kept.length));
  }
});

test("groupedResultIsAPrefixPerGroupWithinBudget", () => {
  forAllCases("groupedPrefixes", 0xbeef, 300, (gen) => {
    const count = gen.nextInt(1, 40);
    const c: ScheduleItem[] = [];
    for (let i = 1; i <= count; i++) {
      c.push(randomItem(gen, i, 1_200_000));
    }
    const groupIds = [1, 2, 3, 4].map((it) => idAt(1000 + it));
    const groups = new Map<CanonicalId, CanonicalId>();
    for (const item of c) groups.set(item.id, gen.pick(groupIds));
    const budget = gen.nextInt(0, 2_000_000);
    const chosen = of(
      bestGroupedFit(c, (it) => groups.get(it.id)!, budget, weightMs),
      c,
    );
    expect(
      chosen.reduce((sum, it) => sum + it.runtimeMs, 0n) <= BigInt(budget),
    ).toBe(true);
    for (const g of groupIds) {
      const all = c.filter((it) => groups.get(it.id) === g);
      const kept = chosen.filter((it) => groups.get(it.id) === g);
      expect(kept).toEqual(all.slice(0, kept.length));
    }
  });
});

// The fits stop filling `reach` once the whole budget is made; the items they choose must be those of the whole table.
test("stoppingEarlyChoosesWhatTheWholeTableWould", () => {
  const whole = (candidates: ScheduleItem[], budget: number): number[] => {
    const size = (i: number) => Number(candidates[i].runtimeMs / 1_000n);
    const reach = new Array<number>(budget + 1).fill(-1);
    reach[0] = -2;
    candidates.forEach((_, i) => {
      for (let s = budget; s >= size(i); s--) {
        if (reach[s] === -1 && reach[s - size(i)] !== -1) reach[s] = i;
      }
    });
    let s = budget;
    while (reach[s] === -1) s--;
    const chosen: number[] = [];
    for (; s > 0; s -= size(reach[s])) chosen.unshift(reach[s]);
    return chosen;
  };
  forAllCases("earlyStop", 903, 300, (gen) => {
    const budget = gen.nextInt(1, 400);
    const candidates = Array.from({ length: gen.nextInt(1, 40) }, (_, i) =>
      testItem(idAt(i + 1), {
        runtimeMs: BigInt(gen.nextInt(1, budget)) * 1_000n,
      }),
    );
    const expected = whole(candidates, budget);
    expect(bestFit(candidates, budget * 1_000, weightMs)).toEqual(expected);
    // Every item its own group: the grouped fit is the same subset-sum.
    expect(
      bestGroupedFit(candidates, (it) => it.id, budget * 1_000, weightMs),
    ).toEqual(expected);
  });
});
