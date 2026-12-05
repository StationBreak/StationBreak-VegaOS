// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { AFTER_HOURS_KEY, isAdultMarked } from "../../../rules/adultMark";
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import {
  QUALIFYING_ITEMS,
  channelOf,
  libraryOf,
  nextDayStart,
  planOf,
} from "../../../testing/plannerFixtures";
import { ChannelFloors } from "../channelFloors";
import { LineupEdits, switchOnEdit } from "../lineupEdits";
import { LineupIds, type Lineup } from "../lineup";
import { StarterCatalog } from "../starterCatalog";

// Ported from LineupPlannerAdultTest.kt (#984): After Hours stays adult when its recipe leaves the catalog and it becomes a custom
// channel. Only a channel the viewer chose becomes custom; the rest of a removed recipe simply goes.

const FILLERS = 48;
const NOW = 12n * 3_600_000n;
const NEXT_DAY = nextDayStart(NOW);
const fillers = Array.from(
  { length: FILLERS },
  (_, i) => `r${String(i).padStart(2, "0")}`,
);
const catalog = testCatalog([
  ...fillers.map((key, i) => recipeOf(key, 120 + i)),
  recipeOf(AFTER_HOURS_KEY, 590, { optIn: true }),
  recipeOf("laughs", 110),
]);
const snap = libraryOf(
  new Map(
    [...fillers, AFTER_HOURS_KEY, "laughs"].map(
      (k) => [k, QUALIFYING_ITEMS] as const,
    ),
  ),
);

function withoutRecipe(key: string): Lineup {
  const planned = planOf(null, snap, catalog, {
    nowMs: NOW,
    boundaryMs: NEXT_DAY,
  });
  const applied = LineupEdits.apply(
    planned,
    switchOnEdit(LineupIds.starter(key), true),
    NOW,
    NEXT_DAY,
    catalog,
  );
  if (applied.kind !== "applied") throw new Error(JSON.stringify(applied));
  const smaller = testCatalog(
    catalog.recipes.filter((r) => r.key !== key),
    { version: 2 },
  );
  return planOf(applied.lineup, snap, smaller, {
    nowMs: NOW,
    boundaryMs: NEXT_DAY,
  });
}

function customRules(lineup: Lineup, key: string) {
  const source = channelOf(lineup, key).source;
  if (source.kind !== "custom") throw new Error("not custom");
  return source.rules;
}

describe("a retired recipe's custom channel and the adult mark", () => {
  it("afterHoursLeavingTheCatalogBecomesAnAdultCustomChannel", () => {
    expect(
      isAdultMarked(
        customRules(withoutRecipe(AFTER_HOURS_KEY), AFTER_HOURS_KEY),
      ),
    ).toBe(true);
  });

  it("anotherStarterLeavingTheCatalogIsNotMarked", () => {
    expect(isAdultMarked(customRules(withoutRecipe("laughs"), "laughs"))).toBe(
      false,
    );
  });

  it("theOnlyOptInRecipeOfTheShippedCatalogIsTheSharedAfterHoursKey", () => {
    expect(
      StarterCatalog.recipes.filter((r) => r.optIn).map((r) => r.key),
    ).toEqual([AFTER_HOURS_KEY]);
  });

  // Not in Fire's test: the marked copy is adult for the floors, wherever it was numbered.
  it("the marked copy floors at 100", () => {
    const lineup = withoutRecipe(AFTER_HOURS_KEY);
    const copy = channelOf(lineup, AFTER_HOURS_KEY);
    expect(ChannelFloors.of(copy, catalog)).toBe(100);
  });
});
