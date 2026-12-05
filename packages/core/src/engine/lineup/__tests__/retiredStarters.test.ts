// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import {
  DAY_MS,
  QUALIFYING_ITEMS,
  channelOf,
  copyChannel,
  libraryOf,
  nextDayStart,
  onKeys,
  planOf,
  withChannel,
} from "../../../testing/plannerFixtures";
import { channelNumber, type Lineup } from "../lineup";

// The planner's retiredToCustom (#1148, #562), by its conditions. Fire tests it through the shipped catalog swap
// (`lineupPlannerMigration.test.ts`); these use a small catalog so each condition is on its own. A recipe leaves the catalog at
// version 2. It is "retired" when the new catalog lists its key in `retiredKeys`, and then an unedited channel the viewer never
// touched, on the air, leaves at the boundary instead of staying on as a custom channel.

const NOW = 12n * 3_600_000n;
const BOUNDARY = nextDayStart(NOW);
const keys = Array.from({ length: 6 }, (_, i) => `r${i}`);
const full = testCatalog(keys.map((k, i) => recipeOf(k, 110 + i)));
const snap = libraryOf(
  new Map(keys.map((k) => [k, QUALIFYING_ITEMS] as const)),
);

function installed(): { lineup: Lineup; gone: string } {
  const lineup = planOf(null, snap, full, { nowMs: NOW, boundaryMs: BOUNDARY });
  const gone = [...onKeys(lineup)]
    .filter((k) => keys.includes(k))
    .sort()[0] as string;
  return { lineup, gone };
}

function replan(lineup: Lineup, gone: string, retired: boolean, version = 2) {
  const catalog = testCatalog(
    full.recipes.filter((r) => r.key !== gone),
    { version, retiredKeys: new Set(retired ? [gone] : []) },
  );
  return planOf(lineup, snap, catalog, { nowMs: NOW, boundaryMs: BOUNDARY });
}

describe("a starter whose recipe left the catalog", () => {
  it("a retired one the viewer never touched is on today and leaves at the boundary, keeping its number", () => {
    const { lineup, gone } = installed();
    const before = channelOf(lineup, gone);
    expect(before.viewerChoice).toBe("none");
    const now = channelOf(replan(lineup, gone, true), gone);
    expect(now.source.kind).toBe("custom");
    expect(now.state).toBe("on");
    expect(now.leavesAtMs).toBe(BOUNDARY);
    expect(channelNumber(now)).toBe(channelNumber(before));
    expect(now.shelfReason).toBeNull();
  });

  it("one that is not retired (just missing from the catalog) stays on as a custom channel", () => {
    const { lineup, gone } = installed();
    const now = channelOf(replan(lineup, gone, false), gone);
    expect(now.source.kind).toBe("custom");
    expect(now.state).toBe("on");
    expect(now.leavesAtMs).toBeNull();
  });

  it("a leave time already set is kept, not moved to a later boundary", () => {
    const { lineup, gone } = installed();
    const early = BOUNDARY - DAY_MS;
    const marked = withChannel(lineup, gone, (c) =>
      copyChannel(c, { leavesAtMs: early }),
    );
    const now = channelOf(replan(marked, gone, true), gone);
    expect(now.leavesAtMs).toBe(early);
  });

  it("the viewer's mark goes down to touched on the way to custom, never up", () => {
    const { lineup, gone } = installed();
    for (const [mark, expected] of [
      ["added", "touched"],
      ["touched", "touched"],
      ["none", "none"],
    ] as const) {
      const marked = withChannel(lineup, gone, (c) =>
        copyChannel(c, { viewerChoice: mark }),
      );
      const now = channelOf(replan(marked, gone, true), gone);
      expect({ mark, got: now.viewerChoice }).toEqual({ mark, got: expected });
    }
  });

  it("nothing changes while the catalog is not newer", () => {
    const { lineup, gone } = installed();
    const same = replan(lineup, gone, true, lineup.catalogVersion);
    expect(channelOf(same, gone).source.kind).toBe("starter");
  });
});
