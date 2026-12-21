// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { CollectionNames } from "../../../model/types";
import { SERVER, USER } from "../../../testing/catalogFixtures";
import { nextDayStart } from "../../../testing/plannerFixtures";
import { syntheticSnapshot } from "../../../synthetic/syntheticSnapshot";
import { LineupPlanner } from "../lineupPlanner";
import { StarterCatalog } from "../starterCatalog";

// Ported from LineupPlannerSizeTest.kt (a JVM test in the reference): a size guard: the whole starter catalog planned
// against a 15,000-item synthetic library, twice (first setup, then a refresh). Every recipe's pool is evaluated once
// per call, so this is about a hundred single passes. It guards against an accidental per-item loop over the recipes,
// not a benchmark.

const ITEMS = 15_000;
const LIMIT_MS = 10_000;
describe("LineupPlanner size", () => {
  it("theFullCatalogAgainstFifteenThousandItemsIsFast", () => {
    const snapshot = syntheticSnapshot(ITEMS);
    const names = new CollectionNames(new Map());
    const began = process.hrtime.bigint();
    const first = LineupPlanner.plan(
      null,
      SERVER,
      USER,
      0,
      snapshot,
      names,
      1n,
      nextDayStart(1n),
    );
    const refreshed = LineupPlanner.plan(
      first,
      SERVER,
      USER,
      0,
      snapshot,
      names,
      2n,
      nextDayStart(2n),
    );
    const elapsedMs = Number((process.hrtime.bigint() - began) / 1_000_000n);
    const on = refreshed.channels.filter((c) => c.state === "on").length;
    console.log(
      `LineupPlannerSizeTest: ${StarterCatalog.recipes.length} recipes, ${snapshot.items.length} items, ` +
        `${on} on, finalised ${refreshed.finalised}, two plans in ${elapsedMs} ms`,
    );
    // "the synthetic library fills enough recipes to finalise"
    expect(first.finalised).toBe(true);
    // `took ${elapsedMs} ms, limit ${LIMIT_MS} ms`
    expect(elapsedMs).toBeLessThan(LIMIT_MS);
  }, 120_000);
});
