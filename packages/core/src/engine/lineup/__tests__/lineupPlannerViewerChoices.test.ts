// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  copyRecipe,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import {
  QUALIFYING_ITEMS,
  channelOf,
  libraryOf,
  planOf,
} from "../../../testing/plannerFixtures";
import { LineupIds, type Lineup } from "../lineup";
import { LineupDefaults } from "../lineupDefaults";
import {
  LineupEdits,
  setNumberEdit,
  switchOffEdit,
  switchOnEdit,
  type LineupEdit,
} from "../lineupEdits";
import type { StarterCatalogView } from "../recipe";

// Ported from LineupPlannerViewerChoicesTest.kt: the planner never undoes what the viewer chose: a switch, or a number.

const five: readonly (readonly [string, number])[] = [
  ["alpha", 110],
  ["bravo", 120],
  ["charlie", 210],
  ["delta", 310],
  ["echo", 410],
];
const base = testCatalog([
  ...five.map(([k, n]) => recipeOf(k, n)),
  recipeOf("tots", 10),
]);

function fills(catalog: StarterCatalogView): Map<string, number> {
  return new Map(
    catalog.recipes.map((r) => [r.key, QUALIFYING_ITEMS] as const),
  );
}

function firstLineup(catalog: StarterCatalogView = base): Lineup {
  const lineup = planOf(null, libraryOf(fills(catalog)), catalog);
  expect(lineup.finalised).toBe(true);
  return lineup;
}

// After the first choice (made at 1,000): a switch-off of a channel that has started hides it.
function edit(
  lineup: Lineup,
  change: LineupEdit,
  catalog: StarterCatalogView = base,
): Lineup {
  const outcome = LineupEdits.apply(
    lineup,
    change,
    2_000n,
    2_000n + 86_400_000n,
    catalog,
  );
  if (outcome.kind !== "applied") {
    throw new Error("Expected Applied but was Refused");
  }
  return outcome.lineup;
}

function replan(
  lineup: Lineup,
  catalog: StarterCatalogView,
  synced = true,
): Lineup {
  return planOf(
    lineup,
    libraryOf(fills(catalog), { collectionsSynced: synced }),
    catalog,
    { nowMs: 9_000n },
  );
}

function onIds(lineup: Lineup): Set<string> {
  return new Set(
    lineup.channels.filter((c) => c.state === "on").map((c) => c.id.value),
  );
}

describe("LineupPlanner viewer choices", () => {
  it("aNewRecipeWhoseDefaultTheViewerHoldsJoinsTheShelfNumberless", () => {
    const held = edit(
      firstLineup(),
      setNumberEdit(LineupIds.starter("alpha"), 150),
    );
    const v2 = testCatalog([...base.recipes, recipeOf("nova", 150)], {
      version: 2,
    });
    const next = replan(held, v2);
    const nova = channelOf(next, "nova");
    expect(nova.state).toBe("shelf");
    expect(nova.numberOverride ?? nova.defaultNumber).toBeNull();
    expect(channelOf(next, "alpha").numberOverride).toBe(150);
    const alpha = channelOf(next, "alpha");
    expect(alpha.numberOverride ?? alpha.defaultNumber).toBe(150);
  });

  it("aChannelTheViewerSwitchedOffStaysOff", () => {
    const off = edit(firstLineup(), switchOffEdit(LineupIds.starter("delta")));
    expect(channelOf(off, "delta").state).toBe("userHidden");
    expect(channelOf(replan(off, base), "delta").state).toBe("userHidden");
    const v2 = testCatalog([...base.recipes, recipeOf("nova", 160)], {
      version: 2,
    });
    expect(channelOf(replan(off, v2), "delta").state).toBe("userHidden");
  });

  it("withARankedCatalogChannelsTheViewerSwitchedOnAboveTheCapStayOn", () => {
    const keys = Array.from(
      { length: LineupDefaults.CAP + 10 },
      (_, i) => "r" + String(i).padStart(2, "0"),
    );
    const catalog = testCatalog(keys.map((k, i) => recipeOf(k, 200 + i)));
    let lineup = firstLineup(catalog);
    const shelf = lineup.channels.filter((c) => c.state === "shelf");
    expect(shelf.length).toBeGreaterThanOrEqual(3);
    for (const c of shelf.slice(0, 3)) {
      lineup = edit(lineup, switchOnEdit(c.id), catalog);
    }
    const on = onIds(lineup);
    expect(on.size).toBe(LineupDefaults.CAP + 3);

    const v2 = testCatalog([...catalog.recipes, recipeOf("nova", 270)], {
      version: 2,
    });
    const nova = LineupIds.starter("nova").value;
    for (const next of [
      replan(lineup, catalog),
      replan(lineup, v2),
      replan(lineup, v2, false),
    ]) {
      const nextOn = onIds(next);
      // every switched-on channel stays on
      expect([...on].every((id) => nextOn.has(id))).toBe(true);
      // no shelf channel switches on
      nextOn.delete(nova);
      expect(nextOn).toEqual(on);
      // An unsynced call holds the newer catalog back, so "nova" may not be on the lineup yet.
      const found = next.channels.find((c) => c.id.value === nova);
      expect(found === undefined || found.state === "shelf").toBe(true);
    }
  });

  // The seat rule (#785), a catalog that selects by identity: the three the viewer switched on sit outside the planner's
  // top 48, so they cost it no seat; every pick stays, the three stay, and no other shelf channel comes on.
  it("withASelectingCatalogChannelsTheViewerSwitchedOnStayOnAndShelveNoPick", () => {
    const keys = Array.from(
      { length: LineupDefaults.CAP + 10 },
      (_, i) => "r" + String(i).padStart(2, "0"),
    );
    const theme = {
      anchors: [],
      themeStudios: [],
      format: null,
      animeOnly: false,
    };
    const catalog = testCatalog(
      keys.map((k, i) =>
        copyRecipe(recipeOf(k, 200 + i), { ordering: "curated", theme }),
      ),
      { selectsByIdentity: true },
    );
    let lineup = firstLineup(catalog);
    const picks = lineup.channels.filter(
      (c) => c.state === "on" && c.source.kind === "starter",
    );
    expect(picks.length).toBe(LineupDefaults.PLANNER_PICKS);
    const shelf = lineup.channels.filter((c) => c.state === "shelf");
    for (const c of shelf.slice(0, 3)) {
      lineup = edit(lineup, switchOnEdit(c.id), catalog);
    }
    const on = onIds(lineup);
    expect(on.size).toBe(LineupDefaults.CAP + 3);

    const next = replan(lineup, catalog);

    const nextOn = new Set(
      next.channels
        .filter((c) => c.state === "on" && c.leavesAtMs === null)
        .map((c) => c.id.value),
    );
    // every switched-on channel stays, and no pick is shelved
    expect(nextOn).toEqual(on);
  });

  it("aViewerNumberSurvivesARecipeLeavingTheCatalog", () => {
    const held = edit(
      firstLineup(),
      setNumberEdit(LineupIds.starter("charlie"), 250),
    );
    const v2 = testCatalog(
      base.recipes.filter((r) => r.key !== "charlie"),
      { version: 2 },
    );
    const after = channelOf(replan(held, v2), "charlie");
    expect(after.source.kind).toBe("custom");
    expect(after.numberOverride).toBe(250);
    expect(after.numberOverride ?? after.defaultNumber).toBe(250);
  });

  it("aViewerSwitchOnOfANumberlessStarterKeepsItsNumber", () => {
    const held = edit(
      firstLineup(),
      setNumberEdit(LineupIds.starter("alpha"), 150),
    );
    const v2 = testCatalog([...base.recipes, recipeOf("nova", 150)], {
      version: 2,
    });
    const joined = replan(held, v2);
    const novaJoined = channelOf(joined, "nova");
    expect(novaJoined.numberOverride ?? novaJoined.defaultNumber).toBeNull();
    const on = edit(joined, switchOnEdit(LineupIds.starter("nova")), v2);
    const chosen = channelOf(on, "nova").numberOverride;
    expect(chosen).not.toBeNull();
    const next = replan(on, v2);
    expect(channelOf(next, "nova").state).toBe("on");
    expect(channelOf(next, "nova").numberOverride).toBe(chosen);
    expect(channelOf(next, "alpha").numberOverride).toBe(150);
  });
});
