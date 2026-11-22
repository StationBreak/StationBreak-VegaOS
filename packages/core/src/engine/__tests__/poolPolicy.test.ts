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
  POOL_KIDS_ONLY,
  POOL_OPEN,
  approvedIsUnrated,
  type PoolPolicy,
} from "../poolPolicy";

// #216: one helper says which policies read Approved as unrated, and the policy switches fail loudly on a kind they do not
// know, so a future kind cannot silently get a reading.

describe("poolPolicy", () => {
  it("onlyTheOpenPolicyReadsApprovedAsARatingOfItsOwn", () => {
    expect(approvedIsUnrated(POOL_OPEN)).toBe(false);
    for (const policy of [POOL_CUSTOM, POOL_KIDS_ONLY, POOL_GROWN_UP]) {
      expect({ kind: policy.kind, strict: approvedIsUnrated(policy) }).toEqual({
        kind: policy.kind,
        strict: true,
      });
    }
  });

  it("aKindTheCodeDoesNotKnowThrowsInEveryPolicySwitch", () => {
    const unknown = { kind: "future" } as unknown as PoolPolicy;
    expect(() => approvedIsUnrated(unknown)).toThrow(/Unknown pool policy/);
    const snap = snapshot({ items: [] });
    // The pool evaluator and the leftovers pool visit an item through the switch; with one item they reach it.
    const one = snapshot({ items: [movie(idOf(1), { rating: "G" })] });
    expect(() => evaluatePool(rules([Src.library(LIB)]), one, unknown)).toThrow(
      /Unknown pool policy/,
    );
    expect(() => leftoversPool(one, new Set(), null, unknown)).toThrow(
      /Unknown pool policy/,
    );
    expect(snap.items).toHaveLength(0);
  });
});
