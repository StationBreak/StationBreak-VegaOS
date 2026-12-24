// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem } from "../../model/types";
import {
  LIB,
  Src,
  idOf,
  movie,
  rules,
  snapshot,
} from "../../testing/snapshots";
import {
  POOL_STEP_ITEMS,
  evaluatePool,
  evaluatePoolSteps,
} from "../poolEvaluator";
import { POOL_GROWN_UP, POOL_KIDS_ONLY, POOL_OPEN } from "../poolPolicy";
import { runSync } from "../stepping";

function library(count: number) {
  const items: RuleItem[] = [];
  for (let n = 1; n <= count; n++) {
    items.push(
      movie(idOf(n), {
        genres: [n % 3 === 0 ? "Drama" : "Comedy"],
        rating: n % 5 === 0 ? "R" : "G",
      }),
    );
  }
  return snapshot({ items });
}

describe("evaluatePoolSteps", () => {
  const big = library(POOL_STEP_ITEMS * 3 + 5);
  const channel = rules([Src.library(LIB)], { maxRating: "PG" });

  it.each([
    ["open", POOL_OPEN],
    ["kidsOnly", POOL_KIDS_ONLY],
    ["grownUp", POOL_GROWN_UP],
  ])("driven to the end it equals evaluatePool (%s)", (_name, policy) => {
    // A library of its own on each side, so neither reads the other's held pool.
    const count = big.items.length;
    expect(runSync(evaluatePoolSteps(channel, library(count), policy))).toEqual(
      evaluatePool(channel, library(count), policy),
    );
  });

  it("yields once per chunk of items, labelled, for a snapshot larger than the chunk", () => {
    const fresh = library(big.items.length);
    // The index is built by another channel's pool, so only this pool's own pass is left to walk.
    evaluatePool({ ...channel, maxRating: null }, fresh, POOL_OPEN);
    const steps = evaluatePoolSteps(channel, fresh, POOL_OPEN);
    const labels: unknown[] = [];
    for (;;) {
      const next = steps.next();
      if (next.done === true) break;
      labels.push(next.value);
    }
    expect(labels).toEqual(["pool-items", "pool-items", "pool-items"]);
  });

  it("hands out the held pool again for the same library, rules and policy, without a second pass", () => {
    const first = evaluatePool(channel, big, POOL_OPEN);
    // A new cut-off over the same items, series and collections, as the day build reads it.
    const again = evaluatePoolSteps(
      { ...channel },
      { ...big, cutoffMs: big.cutoffMs + 1n },
      POOL_OPEN,
    ).next();
    expect(again).toEqual({ done: true, value: first });
    expect(again.value).toBe(first);
  });

  it("evaluates again when the rules, the policy, the series or the collections differ", () => {
    const first = evaluatePool(channel, big, POOL_OPEN);
    const others = [
      evaluatePool({ ...channel, maxRating: "R" }, big, POOL_OPEN),
      evaluatePool(channel, big, POOL_KIDS_ONLY),
      evaluatePool(channel, { ...big, series: new Map(big.series) }, POOL_OPEN),
      evaluatePool(
        channel,
        { ...big, collectionsSynced: !big.collectionsSynced },
        POOL_OPEN,
      ),
    ];
    for (const other of others) expect(other).not.toBe(first);
  });

  it("does not yield for a snapshot smaller than the chunk", () => {
    const steps = evaluatePoolSteps(
      channel,
      library(POOL_STEP_ITEMS - 1),
      POOL_OPEN,
    );
    expect(steps.next().done).toBe(true);
  });

  it("throws the ladder RangeError when called, before any next()", () => {
    const off = { ...channel, maxRating: "NOT-A-RATING" };
    expect(() => evaluatePoolSteps(off, library(0), POOL_OPEN)).toThrow(
      RangeError,
    );
    expect(() => evaluatePool(off, library(0), POOL_OPEN)).toThrow(RangeError);
  });

  it("throws on a duplicate ID found in a later chunk", () => {
    const items = [...library(POOL_STEP_ITEMS + 2).items];
    items.push(items[0]);
    expect(() => evaluatePool(channel, snapshot({ items }), POOL_OPEN)).toThrow(
      /Duplicate item ID/,
    );
  });
});
