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
    expect(runSync(evaluatePoolSteps(channel, big, policy))).toEqual(
      evaluatePool(channel, big, policy),
    );
  });

  it("yields once per chunk of items, labelled, for a snapshot larger than the chunk", () => {
    const steps = evaluatePoolSteps(channel, big, POOL_OPEN);
    const labels: unknown[] = [];
    for (;;) {
      const next = steps.next();
      if (next.done === true) break;
      labels.push(next.value);
    }
    expect(labels).toEqual(["pool-items", "pool-items", "pool-items"]);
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
