// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  LIB,
  Src,
  idOf,
  movie,
  rules,
  snapshot,
} from "../../testing/snapshots";
import { leftoversPool } from "../lineup/leftovers";
import { evaluatePool } from "../poolEvaluator";
import {
  POOL_CUSTOM,
  POOL_GROWN_UP,
  POOL_OPEN,
  type PoolPolicy,
} from "../poolPolicy";

// Ported from ApprovedIsUnratedTest.kt: under `kid-hold-6` (ADR-0028) every app channel reads `Approved` as unrated under a
// ceiling; open is unchanged.
const items = [
  movie(idOf(1), { rating: "Approved" }),
  movie(idOf(2), { rating: "Passed" }),
  movie(idOf(3), { rating: "G" }),
  movie(idOf(4), { rating: "PG-13" }),
];

function ids(policy: PoolPolicy, ceiling: string | null) {
  return evaluatePool(
    rules([Src.library(LIB)], { maxRating: ceiling }),
    snapshot({ items }),
    policy,
  ).items.map((it) => it.id);
}

describe("ApprovedIsUnrated", () => {
  it("approvedAndPassedFailAGAndAPg13CeilingOnACustomChannel", () => {
    expect(ids(POOL_CUSTOM, "G")).toEqual([idOf(3)]);
    expect(ids(POOL_CUSTOM, "PG-13")).toEqual([idOf(3), idOf(4)]);
    expect(ids(POOL_GROWN_UP, "PG-13")).toEqual([idOf(3), idOf(4)]);
  });

  it("withNoCeilingEverythingStillPasses", () => {
    expect(ids(POOL_CUSTOM, null)).toEqual(items.map((it) => it.item.id));
  });

  // The rules-format reference (rating.json, the pool vectors) keeps rule 4: Approved ranks with G there.
  it("theOpenReferenceIsUnchanged", () => {
    expect(ids(POOL_OPEN, "G")).toEqual([idOf(1), idOf(3)]);
  });

  it("aLeftoversPoolReadsApprovedTheSameWay", () => {
    const pool = leftoversPool(
      snapshot({ items }),
      new Set(),
      "PG-13",
      POOL_CUSTOM,
    );
    expect(pool.items.map((it) => it.id)).toEqual([idOf(3), idOf(4)]);
  });
});
