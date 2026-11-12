// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId, type ScheduleItem } from "../../model/types";
import { ORDERING_MODES } from "../../rules/vocabulary";
import { arr, keyOrderItemOf, str, type J } from "../../testing/dayCases";
import {
  MS_MINUTE,
  idOf,
  noGroups,
  testItem,
  testSettings,
} from "../../testing/schedulerSupport";
import { loadVectorFile } from "../../testing/vectors";
import { randomInOrderTurns } from "../orderings";
import { cycle, form } from "../runs";
import type { Run } from "../runs";

// Ported from RunFormationTest.kt. Run formation (spec 08, Unit 2). A run is the `blockLength` group played back to
// back. For `shuffle` and `chronological` it is `blockLength` consecutive items counted from the start of the cycle
// (the last run may be short, and runs never span the cycle's wrap). For `randomInOrder` one turn is one run.

/** `count` movies with IDs 0, 1, 2 ... (as 32 hex digits) and runtimes of 1, 2, 3 ... minutes. */
function itemsOf(count: number): ScheduleItem[] {
  return Array.from({ length: count }, (_, it) =>
    testItem(canonicalId(it.toString(16).padStart(32, "0")), {
      runtimeMs: BigInt(it + 1) * MS_MINUTE,
    }),
  );
}

function ids(runs: readonly Run[]): string[][] {
  return runs.map((r) => r.items.map((it) => it.id as string));
}

function lengths(count: number, blockLength: number): number[] {
  return form(itemsOf(count), blockLength).map((it) => it.items.length);
}

const u64 = (v: unknown): bigint => BigInt(str((v as J).dec));

describe("RunFormation", () => {
  it("blockLengthOneMakesARunOfEveryItem", () => {
    expect(lengths(5, 1)).toEqual([1, 1, 1, 1, 1]);
  });

  it("blockLengthTwoMakesRunsOfTwoAndAShortLastRun", () => {
    expect(lengths(5, 2)).toEqual([2, 2, 1]);
    expect(lengths(4, 2)).toEqual([2, 2]);
  });

  it("blockLengthOneHundredMakesOneRunOfAPoolOfFewer", () => {
    expect(lengths(7, 100)).toEqual([7]);
    expect(lengths(101, 100)).toEqual([100, 1]);
    expect(lengths(100, 100)).toEqual([100]);
  });

  it("aPoolSmallerThanARunIsOneShortRun", () => {
    expect(lengths(2, 3)).toEqual([2]);
    expect(lengths(1, 2)).toEqual([1]);
  });

  it("anEmptyPoolHasNoRuns", () => {
    expect(lengths(0, 3)).toEqual([]);
  });

  it("runsAreCountedFromTheStartOfTheCycleAndNeverSpanTheWrap", () => {
    // 5 items, runs of 2: the cycle is [0 1][2 3][4]. The next cycle starts a new run at item 0, so item 4 does not
    // join item 0 into a run of two.
    const runs = form(itemsOf(5), 2);
    const indexes = runs.map((r) => r.items.map((it) => parseInt(it.id, 16)));
    expect(indexes).toEqual([[0, 1], [2, 3], [4]]);
  });

  it("aRunsRuntimeIsTheSumOfItsItemsRuntimes", () => {
    const runs = form(itemsOf(5), 2); // runtimes 1..5 minutes
    expect(runs.map((it) => it.runtimeMs)).toEqual([
      3n * MS_MINUTE,
      7n * MS_MINUTE,
      5n * MS_MINUTE,
    ]);
  });

  it("aRandomInOrderTurnIsOneRunWhateverTheGroupSizes", () => {
    const series = idOf("5");
    const eps: ScheduleItem[] = [1, 2, 3].map((it) => ({
      ...testItem(canonicalId(`a${it}`.padEnd(32, "0")), { kind: "Episode" }),
      seriesId: series,
      seasonNumber: 1,
      episodeNumber: it,
    }));
    const movie = testItem(idOf("9"));
    const settings = testSettings({
      orderingMode: "randomInOrder",
      blockLength: 2,
      seed: 3n,
    });
    const runs = cycle(settings, [...eps, movie], 0n, noGroups());
    const turns = randomInOrderTurns([...eps, movie], 3n, 2);
    expect(ids(runs)).toEqual(turns.map((t) => t.map((it) => it.id as string)));
    expect(new Set(runs.map((it) => it.items.length))).toEqual(new Set([1, 2]));
    expect(runs.reduce((sum, it) => sum + it.items.length, 0)).toBe(
      eps.length + 1,
    );
  });

  it("randomInOrderIgnoresTheEpochSeedAndShuffleUsesIt", () => {
    const pool = itemsOf(12);
    const random = testSettings({ orderingMode: "randomInOrder", seed: 4n });
    expect(ids(cycle(random, pool, 1n, noGroups()))).toEqual(
      ids(cycle(random, pool, 2n, noGroups())),
    );
    const shuffle = testSettings({ orderingMode: "shuffle", seed: 4n });
    expect(ids(cycle(shuffle, pool, 1n, noGroups()))).not.toEqual(
      ids(cycle(shuffle, pool, 2n, noGroups())),
    );
  });

  // The independent reference's cases: order and runs for every mode, from key-order.json.

  const vectors = loadVectorFile<{ vectors: J[] }>("key-order.json").vectors;

  it("everyVectorCaseFormsTheReferencesRuns", () => {
    for (const c of vectors) {
      const mode = ORDERING_MODES.find((it) => it === str(c.mode));
      if (mode === undefined) throw new RangeError(`mode ${str(c.mode)}`);
      const seed = c.seed === undefined ? 0n : u64(c.seed);
      const seedN = c.seedN === undefined ? 0n : u64(c.seedN);
      const blockLength = Number(str(c.blockLength));
      const settings = testSettings({
        orderingMode: mode,
        seed,
        blockLength,
      });
      const expected = c.runs as string[][];
      const pool = arr(c, "items").map(keyOrderItemOf);
      expect([
        str(c.name),
        ids(cycle(settings, pool, seedN, noGroups())),
      ]).toEqual([str(c.name), expected]);
    }
  });
});
