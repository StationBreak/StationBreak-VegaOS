// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import { copyChannel, nextDayStart } from "../../../testing/plannerFixtures";
import { NO_NAMES, SERVER } from "../../../testing/catalogFixtures";
import { idOf, movie, snapshot } from "../../../testing/snapshots";
import type { CanonicalId } from "../../../model/types";
import { runSync } from "../../stepping";
import { Planning } from "../planning";
import { PlannerSelection } from "../plannerSelection";
import { createLineup, type Lineup, type LineupChannel } from "../lineup";

// Ported from BandCapTest.kt (#1078, #1088), the planner half: a starter's pool is scored under the ceiling the day build airs it
// under, so a starter moved into the Family or Teen band is scored on what its day airs. The `ChannelCeilings` half is in
// `channelCeilings.test.ts`.

const catalog = testCatalog([recipeOf("alpha", 310)]);
const recipe = catalog.recipes[0];

const family = movie(idOf(1), { rating: "G", genres: ["alpha"] });
const teen = movie(idOf(2), { rating: "PG-13", genres: ["alpha"] });
const adult = movie(idOf(3), { rating: "R", genres: ["alpha"] });
const snap = snapshot({ items: [family, teen, adult] });

function planning(): Planning {
  const boundaryMs = nextDayStart(1_000n);
  return new Planning({
    serverId: SERVER,
    offset: 0,
    snapshot: snap,
    collections: NO_NAMES,
    catalog,
    nowMs: 1_000n,
    boundaryMs,
    household: true,
    householdToday: true,
  });
}

// The planner's view of the unedited grown-up starter "alpha" (no ceiling of its own) at `number`.
function scoredPool(number: number | null): Set<CanonicalId> {
  const p = planning();
  const moved = copyChannel(
    p.starterChannel(recipe, 310, "on", p.resolve(recipe)),
    { numberOverride: number },
  );
  const lineup: Lineup = createLineup({
    serverId: SERVER,
    userId: SERVER,
    catalogVersion: 1,
    utcOffsetMinutes: 0,
    finalised: true,
    channels: [moved as LineupChannel],
  });
  return new Set(
    runSync(PlannerSelection.curationOfSteps(moved, lineup, p, true)).pool.map(
      (i) => i.id,
    ),
  );
}

describe("the planner scores a starter under its day's ceiling", () => {
  it("theStatsOfAStarterMovedIntoAYoungBandCountWhatItsDayAirs", () => {
    expect(scoredPool(null)).toEqual(
      new Set([family.item.id, teen.item.id, adult.item.id]),
    );
    expect(scoredPool(50)).toEqual(new Set([family.item.id]));
    expect(scoredPool(80)).toEqual(new Set([family.item.id, teen.item.id]));
  });
});
