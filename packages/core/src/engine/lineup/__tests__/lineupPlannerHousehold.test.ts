// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { CollectionNames, type RuleSnapshot } from "../../../model/types";
import {
  SERVER,
  USER,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import {
  QUALIFYING_ITEMS,
  channelOf,
  copyChannel,
  libraryOf,
  nextDayStart,
  planOf,
  withChannel,
} from "../../../testing/plannerFixtures";
import { collection, idOf } from "../../../testing/snapshots";
import { createLineup, type Lineup } from "../lineup";
import { LineupPlanner } from "../lineupPlanner";
import { Planning } from "../planning";

// Ported from LineupPlannerHouseholdTest.kt: with "Use my collections" off the planner ranks starters on the pools
// they will air (spec 23).

const five: readonly (readonly [string, number])[] = [
  ["alpha", 110],
  ["bravo", 120],
  ["charlie", 210],
  ["delta", 310],
  ["echo", 410],
];

// A recipe that fills only through a household collection (not named "... Collection"): its genre holds no items.
const house = recipeOf("house", 130, { hints: ["Box Set 2"] });
const withHouse = testCatalog([
  ...five.map(([k, n]) => recipeOf(k, n)),
  recipeOf("tots", 10),
  house,
]);
const boxSet = idOf(0xb2);
const boxNames = new CollectionNames(new Map([[boxSet, "Box Set 2"]]));

function householdLibrary(): RuleSnapshot {
  const fills = new Map<string, number>([
    ...withHouse.recipes.map((r) => [r.key, QUALIFYING_ITEMS] as const),
    ["members", QUALIFYING_ITEMS],
    ["house", 0],
  ]);
  const library = libraryOf(fills);
  const members = new Set(
    library.items
      .filter((it) => it.genres.includes("members"))
      .map((it) => it.item.id),
  );
  return {
    ...library,
    collections: new Map([
      [boxSet, collection(boxSet, { movies: members, name: "Box Set 2" })],
    ]),
  };
}

describe("LineupPlanner household", () => {
  it("householdOffChangesWhatThePlannerRanks", () => {
    const library = householdLibrary();

    function ranked(household: boolean): string[] {
      const planning = new Planning({
        serverId: SERVER,
        offset: 0,
        snapshot: library,
        collections: boxNames,
        catalog: withHouse,
        nowMs: 1_000n,
        boundaryMs: nextDayStart(1_000n),
        household,
      });
      return planning
        .ranked(withHouse.recipes.map((r) => [r, planning.resolve(r)] as const))
        .map((r) => r.key);
    }
    expect(ranked(true)).toContain("house");
    // "its pool is only a household collection, so it ranks as empty"
    expect(ranked(false)).not.toContain("house");
    expect(five.every(([k]) => ranked(false).includes(k))).toBe(true);
  });

  it("theLineupsFlagDecidesWhichShelvedStarterSwitchesOn", () => {
    const library = householdLibrary();
    const first = planOf(null, library, withHouse, { names: boxNames });
    expect(channelOf(first, "house").state).toBe("on");
    const shelved = withChannel(first, "house", (c) =>
      copyChannel(c, { state: "shelf" }),
    );
    const on = planOf(shelved, library, withHouse, { names: boxNames });
    expect(channelOf(on, "house").state).toBe("on");
    const off = createLineup({ ...shelved, useMyCollections: false });
    expect(
      channelOf(planOf(off, library, withHouse, { names: boxNames }), "house")
        .state,
    ).toBe("shelf");
  });

  // A shelved "house" with the flag and the basis given; refreshed at 14:00, so today began at 06:00.
  function refreshed(flag: boolean, basisHousehold: boolean | null): Lineup {
    const library = householdLibrary();
    const shelved = withChannel(
      planOf(null, library, withHouse, { names: boxNames }),
      "house",
      (c) => copyChannel(c, { state: "shelf" }),
    );
    const nowMs = 14n * 3_600_000n;
    const boundary = nextDayStart(nowMs);
    const basis =
      basisHousehold === null
        ? null
        : { fromMs: boundary, on: new Set<never>(), household: basisHousehold };
    const lineup = createLineup({
      ...shelved,
      useMyCollections: flag,
      curationBasis: basis,
    });
    return planOf(lineup, library, withHouse, {
      nowMs,
      names: boxNames,
      boundaryMs: boundary,
    });
  }

  it("aStarterIsSwitchedOnOnlyIfItFillsUnderTodaysFlagAndTomorrows", () => {
    expect(channelOf(refreshed(true, null), "house").state).toBe("on");
    // Switched off earlier today: today still has the household's collections, tomorrow does not.
    expect(channelOf(refreshed(false, true), "house").state).toBe("shelf");
    // Switched back on today after having been off: tomorrow has them, today's day build does not.
    expect(channelOf(refreshed(true, false), "house").state).toBe("shelf");
  });

  // A setting survives a plan: a lineup not yet finalised keeps its flag through its first choice, which ranks under
  // it and applies it at once (no basis), as a reset does.
  it("anUnfinalisedLineupKeepsItsFlagThroughTheFirstChoice", () => {
    const library = householdLibrary();
    const basis = {
      fromMs: nextDayStart(1_000n),
      on: new Set<never>(),
      household: true,
    };
    const unfinalised = createLineup({
      serverId: SERVER,
      userId: USER,
      catalogVersion: 1,
      utcOffsetMinutes: 0,
      finalised: false,
      channels: [],
      useMyCollections: false,
      curationBasis: basis,
    });

    const chosen = planOf(unfinalised, library, withHouse, { names: boxNames });

    expect(chosen.finalised).toBe(true);
    expect(chosen.useMyCollections).toBe(false);
    // "the flag applies at once, as on a reset"
    expect(chosen.curationBasis).toBeNull();
    // "ranked with the household's collections off"
    expect(channelOf(chosen, "house").state).toBe("shelf");
    // Still waiting for the collection pass: the flag stays all the same.
    const waiting = planOf(
      unfinalised,
      { ...library, collectionsSynced: false },
      withHouse,
      { names: boxNames },
    );
    expect(waiting.finalised).toBe(false);
    expect(waiting.useMyCollections).toBe(false);
    // "kept while nothing is chosen"
    expect(waiting.curationBasis).toEqual(basis);
  });

  // A reset plans from nothing and carries the flag of the lineup it replaces.
  it("aLineupPlannedFromNothingTakesTheFlagItIsGiven", () => {
    const library = householdLibrary();

    function fromNothing(flag: boolean): Lineup {
      return LineupPlanner.plan(
        null,
        SERVER,
        USER,
        0,
        library,
        boxNames,
        1_000n,
        nextDayStart(1_000n),
        { catalog: withHouse, useMyCollections: flag },
      );
    }
    const off = fromNothing(false);
    expect(off.useMyCollections).toBe(false);
    expect(channelOf(off, "house").state).toBe("shelf");
    const on = fromNothing(true);
    expect(on.useMyCollections).toBe(true);
    expect(channelOf(on, "house").state).toBe("on");
  });
});
