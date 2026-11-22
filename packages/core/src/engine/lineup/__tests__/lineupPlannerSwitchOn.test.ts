// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleSnapshot } from "../../../model/types";
import { NO_EXTRAS } from "../../../rules/types";
import {
  NO_NAMES,
  SERVER,
  USER,
  copyRecipe,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import { rules } from "../../../testing/curationFixtures";
import { KotlinRandom } from "../../../testing/kotlinRandom";
import {
  DAY_MS,
  DAY_START_MS,
  QUALIFYING_ITEMS,
  channelOf,
  copyChannel,
  libraryOf,
  nextDayStart,
  onKeys,
  planOf,
  withChannel,
} from "../../../testing/plannerFixtures";
import {
  createLineup,
  createLineupChannel,
  LineupIds,
  starterSource,
  VIEWER_CHOICES,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupDefaults } from "../lineupDefaults";
import {
  LineupEdits,
  setNumberEdit,
  switchOffEdit,
  switchOnEdit,
  type LineupEdit,
} from "../lineupEdits";
import { LineupPlanner } from "../lineupPlanner";
import { rolled } from "../lineupRoll";
import type { Recipe, StarterCatalogView } from "../recipe";
import type { Theme } from "../theme";

// Ported from LineupPlannerSwitchOnTest.kt: a starter the viewer switches on adds a channel and takes no planner seat
// (ADR-0023, "the viewer's channels take no seats"). The fixtures are 56 starters that each fill alone in a genre of
// their own, so no two share a title: a starter joining the homing never thins another, and "no pick leaves" can be
// asserted. Ties go to the lower number, so r00..r47 are the planner's picks. Sizes are counted as on and not leaving,
// as on the air after the boundary.

const STARTERS = 56;
const THREE = 3;
const SIX = 6;
const MIXES = 12;
const noon = 12n * 3_600_000n;
const boundary = nextDayStart(noon);
const dayTwoNoon = boundary + noon - DAY_START_MS;
const boundaryTwo = nextDayStart(dayTwoNoon);

const EMPTY_THEME: Theme = {
  anchors: [],
  themeStudios: [],
  format: null,
  animeOnly: false,
};

function themed(recipe: Recipe): Recipe {
  return copyRecipe(recipe, { ordering: "curated", theme: EMPTY_THEME });
}

const keys = Array.from(
  { length: STARTERS },
  (_, i) => `r${String(i).padStart(2, "0")}`,
);
const recipes = keys.map((k, i) => themed(recipeOf(k, 110 + i)));
const catalog = testCatalog(recipes, { selectsByIdentity: true });
const room = LineupDefaults.PLANNER_PICKS;

function library(raised: Record<string, number> = {}): RuleSnapshot {
  return libraryOf(
    new Map(keys.map((k) => [k, raised[k] ?? QUALIFYING_ITEMS] as const)),
  );
}

function first(): Lineup {
  const lineup = planOf(null, library(), catalog);
  expect(lineup.finalised).toBe(true);
  return lineup;
}

function plan(
  lineup: Lineup,
  nowMs: bigint,
  boundaryMs: bigint,
  snapshot: RuleSnapshot = library(),
): Lineup {
  return planOf(lineup, snapshot, catalog, { nowMs, boundaryMs });
}

function applied(
  lineup: Lineup,
  change: LineupEdit,
  nowMs: bigint,
  boundaryMs: bigint,
  c: StarterCatalogView,
): Lineup {
  const outcome = LineupEdits.apply(lineup, change, nowMs, boundaryMs, c);
  if (outcome.kind !== "applied") throw new Error(`refused: ${outcome.kind}`);
  return outcome.lineup;
}

function edit(
  lineup: Lineup,
  change: LineupEdit,
  nowMs: bigint = noon,
  boundaryMs: bigint = boundary,
): Lineup {
  return applied(lineup, change, nowMs, boundaryMs, catalog);
}

const on = (key: string) => switchOnEdit(LineupIds.starter(key));
const off = (key: string) => switchOffEdit(LineupIds.starter(key));

// The starters on the air once the boundary has passed: on, and not leaving by then.
function starters(lineup: Lineup, at: bigint): LineupChannel[] {
  return rolled(lineup, at).channels.filter(
    (c) => c.state === "on" && c.source.kind === "starter",
  );
}

function anyLeaving(lineup: Lineup): boolean {
  return lineup.channels.some((c) => c.state === "on" && c.leavesAtMs !== null);
}

const choiceOf = (lineup: Lineup, key: string) =>
  channelOf(lineup, key).viewerChoice;

// Day one: hide r00, r01 and r02 and let the boundary pass, so r48..r50 start in their places. Returns the lineup on day
// two (after the boundary), where a switch-on is no longer an undo.
function dayTwoWithThreeHidden(): Lineup {
  let lineup = first();
  for (const key of keys.slice(0, THREE)) lineup = edit(lineup, off(key));
  lineup = plan(lineup, noon, boundary);
  return rolled(lineup, dayTwoNoon);
}

describe("LineupPlanner switch-on", () => {
  // On main (and the planner before this change) the three hidden picks switched back on are ranked pins in the top.
  it("hiddenFormerPicksSwitchedOnAfterTheBoundaryAddChannelsAndShelveNoPick", () => {
    let lineup = dayTwoWithThreeHidden();
    const before = starters(lineup, dayTwoNoon).length;
    // r03..r50 are the picks
    expect(before).toBe(room);
    for (const key of keys.slice(0, THREE)) {
      lineup = edit(lineup, on(key), dayTwoNoon, boundaryTwo);
    }

    const next = plan(lineup, dayTwoNoon, boundaryTwo);

    // three switched on, three channels added
    expect(starters(next, boundaryTwo).length).toBe(before + THREE);
    // no pick of the planner is shelved (the starters share no titles)
    expect(anyLeaving(next)).toBe(false);
  });

  // The same switch-on on the same day is an undo: the pick comes back with its mark, and the room is as it was.
  it("aPickSwitchedOffAndBackOnTheSameDayChangesNothing", () => {
    const start = first();
    const offOn = edit(edit(start, off("r00")), on("r00"));

    expect(choiceOf(offOn, "r00")).toBe("touched");
    const next = plan(offOn, noon, boundary);
    expect(starters(next, boundary).length).toBe(
      starters(start, boundary).length,
    );
    expect(onKeys(next)).toEqual(onKeys(start));
    expect(anyLeaving(next)).toBe(false);
  });

  // r48..r50 start at the boundary in place of three hidden picks; the viewer shelves r48 before it airs (a kept
  // starter), the boundary passes, and the viewer switches it on again: r48 is in the top, and takes no seat.
  it("aKeptStarterInTheTopSwitchedOnAfterTheBoundaryTakesNoSeat", () => {
    let lineup = edit(first(), off("r00"));
    lineup = plan(lineup, noon, boundary);
    expect(channelOf(lineup, "r48").state).toBe("on");
    lineup = edit(lineup, off("r48"));
    lineup = plan(lineup, noon, boundary);
    expect(channelOf(lineup, "r48").state).toBe("shelf");
    // the viewer's switch-off is a choice
    expect(channelOf(lineup, "r48").chosenByViewer).toBe(true);
    lineup = rolled(plan(lineup, dayTwoNoon, boundaryTwo), dayTwoNoon);
    const before = starters(lineup, dayTwoNoon).length;

    lineup = edit(lineup, on("r48"), dayTwoNoon, boundaryTwo);
    const next = plan(lineup, dayTwoNoon, boundaryTwo);

    expect(starters(next, boundaryTwo).length).toBe(before + 1);
    expect(anyLeaving(next)).toBe(false);
  });

  // A starter switched on from the shelf, outside the top, whose score then rises into the top as the library grows.
  it("aSwitchedOnStarterTakesNoSeatWhenItsScoreRisesIntoTheTop", () => {
    const switchedOn = edit(first(), on("r50"));
    const before = starters(switchedOn, boundary).length;

    const grown = library({ r50: QUALIFYING_ITEMS * 3 });
    const next = plan(switchedOn, noon, boundary, grown);

    expect(starters(next, boundary).length).toBe(before);
    expect(anyLeaving(next)).toBe(false);
    expect(choiceOf(next, "r50")).toBe("added");
  });

  // The same through a renumber first: the starter is a kept one (renumbered, then switched on).
  it("aRenumberedShelfStarterSwitchedOnAddsAChannel", () => {
    let lineup = edit(first(), setNumberEdit(LineupIds.starter("r50"), 181));
    const grown = library({ r50: QUALIFYING_ITEMS * 3 });
    lineup = rolled(plan(lineup, noon, boundary, grown), dayTwoNoon);
    const before = starters(lineup, dayTwoNoon).length;
    expect(channelOf(lineup, "r50").state).toBe("shelf");

    lineup = edit(lineup, on("r50"), dayTwoNoon, boundaryTwo);
    const next = plan(lineup, dayTwoNoon, boundaryTwo, grown);

    expect(starters(next, boundaryTwo).length).toBe(before + 1);
    expect(anyLeaving(next)).toBe(false);
  });

  // An untouched starter with no number is not a candidate; switching it on gives it a number of the viewer's. Its
  // score is in the top.
  it("aNumberlessShelfStarterSwitchedOnTakesNoSeat", () => {
    const numberless = withChannel(first(), "r50", (c) =>
      copyChannel(c, {
        state: "shelf",
        defaultNumber: null,
        numberOverride: null,
      }),
    );
    const switchedOn = edit(numberless, on("r50"));
    const before = starters(switchedOn, boundary).length;

    const grown = library({ r50: QUALIFYING_ITEMS * 3 });
    const next = plan(switchedOn, noon, boundary, grown);

    expect(starters(next, boundary).length).toBe(before);
    expect(anyLeaving(next)).toBe(false);
  });

  // The channels the viewer switches on and the ones the planner already shelved on day two: each adds exactly one.
  it("switchingOnSixStartersAddsExactlySix", () => {
    let lineup = dayTwoWithThreeHidden();
    const before = starters(lineup, dayTwoNoon).length;
    for (const key of [
      ...keys.slice(0, THREE),
      ...keys.slice(51, 51 + THREE),
    ]) {
      lineup = edit(lineup, on(key), dayTwoNoon, boundaryTwo);
    }

    const next = plan(lineup, dayTwoNoon, boundaryTwo);

    expect(starters(next, boundaryTwo).length).toBe(before + SIX);
  });

  // A numbered shelf starter below the top: already free on main (homed, ranked outside the top), so this guards it.
  it("aNumberedBelowCapStarterSwitchedOnAddsOne", () => {
    const before = starters(first(), boundary).length;

    const next = plan(edit(first(), on("r52")), noon, boundary);

    expect(starters(next, boundary).length).toBe(before + 1);
    expect(anyLeaving(next)).toBe(false);
  });

  // Guards the "a mark only goes up" rule: the starter is Added, inside the top (a rise of its score), and the renumber
  // must not turn it into a ranked pin.
  it("renumberingAnAddedStarterInsideTheTopStillTakesNoSeat", () => {
    const grown = library({ r50: QUALIFYING_ITEMS * 3 });
    let lineup = rolled(
      plan(edit(first(), on("r50")), noon, boundary, grown),
      dayTwoNoon,
    );
    const before = starters(lineup, dayTwoNoon).length;
    expect(before).toBeGreaterThan(room);

    lineup = edit(
      lineup,
      setNumberEdit(LineupIds.starter("r50"), 181),
      dayTwoNoon,
      boundaryTwo,
    );
    const next = plan(lineup, dayTwoNoon, boundaryTwo, grown);

    expect(choiceOf(next, "r50")).toBe("added");
    expect(starters(next, boundaryTwo).length).toBe(before);
    expect(anyLeaving(next)).toBe(false);
  });

  // A leaving pick switched off and on the same day is an undo, and the pick stays Added: it takes no seat when its score
  // grows into the top. A pick leaves at the boundary when a recipe's items drop away: r00's fill falls.
  it("aLeavingPickSwitchedOffAndBackOnTheSameDayStaysAddedAndTakesNoSeat", () => {
    const thin = library({ r00: 0 });
    const leaving = plan(first(), noon, boundary, thin);
    // r00 leaves at the boundary
    expect(channelOf(leaving, "r00").leavesAtMs).toBe(boundary);

    const undone = edit(edit(leaving, off("r00")), on("r00"));
    expect(choiceOf(undone, "r00")).toBe("added");
    expect(channelOf(undone, "r00").leavesAtMs).toBeNull();

    const before = starters(undone, boundary).length;
    const next = plan(
      undone,
      noon,
      boundary,
      library({ r00: QUALIFYING_ITEMS * 3 }),
    );
    expect(starters(next, boundary).length).toBe(before);
    expect(anyLeaving(next)).toBe(false);
  });

  // The switch-off of a leaving pick holds Added only until the boundary passes (`rolled`).
  it("aHiddenAddedStarterIsLoweredToTouchedOnceTheBoundaryPasses", () => {
    const thin = library({ r00: 0 });
    const hidden = edit(plan(first(), noon, boundary, thin), off("r00"));
    expect(channelOf(hidden, "r00").state).toBe("userHidden");
    expect(choiceOf(hidden, "r00")).toBe("added");

    expect(choiceOf(rolled(hidden, boundary - 1n), "r00")).toBe("added");
    expect(choiceOf(rolled(hidden, boundary), "r00")).toBe("touched");
  });

  // A starting pick the viewer switches off and on again (a waiting pick) is an undo: no growth. The planner's own
  // unpick of a starting pick is not: it stamps the time, so a switch-on of it adds a channel.
  it("aStartingPickSwitchedOffAndBackOnIsUndoneButOneThePlannerUnpickedIsNot", () => {
    let lineup = plan(edit(first(), off("r00")), noon, boundary);
    expect(channelOf(lineup, "r48").onSinceMs).toBe(boundary);

    const offOn = edit(edit(lineup, off("r48")), on("r48"));
    expect(choiceOf(offOn, "r48")).toBe("touched");

    // The library loses r48's titles before the boundary: the planner unpicks it, never aired.
    lineup = plan(lineup, noon, boundary, library({ r48: 0 }));
    expect(channelOf(lineup, "r48").state).toBe("shelf");
    // the unpick is stamped with the time it was made
    expect(channelOf(lineup, "r48").onSinceMs).toBe(noon);
    expect(choiceOf(lineup, "r48")).toBe("none");
    const again = edit(lineup, on("r48"), noon, boundary);
    expect(choiceOf(again, "r48")).toBe("added");
  });

  it("anOptInStarterSwitchedOnIsTouchedNeverAdded", () => {
    const optIn = themed(recipeOf("late", 520, { optIn: true }));
    const withLate = testCatalog([...catalog.recipes, optIn], {
      selectsByIdentity: true,
    });
    const snapshot = libraryOf(
      new Map([...keys, "late"].map((k) => [k, QUALIFYING_ITEMS] as const)),
    );
    const lineup = planOf(null, snapshot, withLate);

    const switched = applied(
      lineup,
      switchOnEdit(LineupIds.starter("late"), true),
      noon,
      boundary,
      withLate,
    );

    expect(choiceOf(switched, "late")).toBe("touched");
  });

  it("aRenumberOrSwapNeverMakesAStarterAdded", () => {
    const renumbered = edit(
      first(),
      setNumberEdit(LineupIds.starter("r10"), 180),
    );
    expect(choiceOf(renumbered, "r10")).toBe("touched");
    const shelf = edit(first(), setNumberEdit(LineupIds.starter("r50"), 181));
    expect(choiceOf(shelf, "r50")).toBe("touched");
  });

  // A reset rebuilds the starters fresh: the marks drop.
  it("aResetDropsTheMarks", () => {
    const switchedOn = edit(first(), on("r50"));
    expect(choiceOf(switchedOn, "r50")).toBe("added");

    const reset = LineupPlanner.plan(
      null,
      SERVER,
      USER,
      0,
      library(),
      NO_NAMES,
      noon,
      boundary,
      { catalog },
    );

    expect(reset.channels.every((c) => c.viewerChoice === "none")).toBe(true);
  });

  // The recipe leaves the catalog: the starter becomes a custom channel, which cannot hold the mark.
  it("aCatalogRemovalClearsTheMark", () => {
    const switchedOn = edit(first(), on("r50"));
    const withoutIt = testCatalog(
      catalog.recipes.filter((r) => r.key !== "r50"),
      { selectsByIdentity: true, version: 2 },
    );

    const next = planOf(switchedOn, library(), withoutIt, {
      nowMs: noon,
      boundaryMs: boundary,
    });

    const channel = next.channels.find(
      (c) => c.id.value === LineupIds.starter("r50").value,
    ) as LineupChannel;
    expect(channel.source.kind).toBe("custom");
    expect(channel.viewerChoice).toBe("touched");
  });

  // A mark Added on a channel that is off: Shelf counts as kept, a hidden one is no candidate and keeps the mark.
  it("aSwitchedOffAddedStarterKeepsItsMarkAndCostsNoSeat", () => {
    const hidden = edit(edit(first(), on("r50")), off("r50"));
    const next = plan(
      hidden,
      noon,
      boundary,
      library({ r50: QUALIFYING_ITEMS * 3 }),
    );

    expect(channelOf(next, "r50").state).toBe("userHidden");
    expect(choiceOf(next, "r50")).toBe("added");
    expect(anyLeaving(next)).toBe(false);
  });

  // ---- The undo does not depend on the curation basis, which only a curated starter has ----

  const plainRules = rules([
    { kind: "genre", name: "plain", extras: NO_EXTRAS },
  ]);

  // Starters whose rules are not in the curated order: no basis is ever recorded for them.
  function plainStarter(
    key: string,
    number: number,
    state: LineupChannel["state"] = "on",
    leavesAtMs: bigint | null = null,
    onSinceMs = 5n,
  ): LineupChannel {
    return createLineupChannel({
      id: LineupIds.starter(key),
      defaultNumber: number,
      numberOverride: null,
      nameOverride: null,
      state,
      source: starterSource({
        recipeKey: key,
        edited: false,
        rules: plainRules,
      }),
      onSinceMs,
      viewerChoice: "none",
      leavesAtMs,
      shelfReason: state === "shelf" ? "belowCap" : null,
    });
  }

  const plainCatalog = testCatalog([
    recipeOf("a", 110),
    recipeOf("b", 120),
    recipeOf("c", 130),
  ]);

  function plainLineup(...channels: LineupChannel[]): Lineup {
    return createLineup({
      serverId: SERVER,
      userId: USER,
      catalogVersion: 1,
      utcOffsetMinutes: 0,
      finalised: true,
      channels,
    });
  }

  function plainEdit(lineup: Lineup, change: LineupEdit): Lineup {
    return applied(lineup, change, noon, boundary, plainCatalog);
  }

  // FAILS BEFORE THE FIX: with no basis the same-day switch-on read as an addition.
  it("aNonCuratedPickSwitchedOffAndBackOnTheSameDayIsNotAnAddition", () => {
    const lineup = plainLineup(
      plainStarter("a", 110),
      plainStarter("b", 120),
      plainStarter("c", 130),
    );

    const offed = plainEdit(lineup, off("a"));
    // no basis is recorded for a starter that is not curated
    expect(offed.curationBasis).toBeNull();
    const back = plainEdit(offed, on("a"));

    expect(choiceOf(back, "a")).toBe("touched");
  });

  // FAILS BEFORE THE FIX: the lowering waited for a basis whose boundary had passed.
  it("aHiddenAddedChannelIsLoweredAtTheBoundaryWithNoBasisRecorded", () => {
    const leaving = plainLineup(
      plainStarter("a", 110, "on", boundary),
      plainStarter("b", 120),
    );

    const hidden = plainEdit(leaving, off("a"));

    expect(hidden.curationBasis).toBeNull();
    expect(choiceOf(hidden, "a")).toBe("added");
    expect(choiceOf(rolled(hidden, boundary - 1n), "a")).toBe("added");
    const after = channelOf(rolled(hidden, boundary), "a");
    expect(after.viewerChoice).toBe("touched");
    expect(after.state).toBe("userHidden");
    expect(after.leavesAtMs).toBeNull();
    // After the boundary a switch-on is an addition again.
    expect(choiceOf(plainEdit(rolled(hidden, boundary), on("a")), "a")).toBe(
      "added",
    );
  });

  // Undoing the switch-off of a leaving pick equals keeping it: it stays an addition.
  it("undoingTheSwitchOffOfALeavingPickEqualsKeepingIt", () => {
    const leaving = plainLineup(
      plainStarter("a", 110, "on", boundary),
      plainStarter("b", 120),
    );

    const undone = plainEdit(plainEdit(leaving, off("a")), on("a"));

    expect(choiceOf(undone, "a")).toBe("added");
    expect(channelOf(undone, "a").leavesAtMs).toBeNull();
  });

  // A planner unpick written by an older build (a Shelf starter whose time is still ahead, unmarked), then renumbered
  // (so marked Touched), then switched on before the boundary: read as the undo of a switch-off, so Touched, until the
  // boundary. After it, the same switch-on is an addition.
  it("anOlderBuildsUnpickThenRenumberedAndSwitchedOnBeforeTheBoundaryReadsAsTouched", () => {
    const unpicked = plainStarter("a", 110, "shelf", null, boundary);
    const start = plainLineup(unpicked, plainStarter("b", 120));
    const renumbered = plainEdit(
      start,
      setNumberEdit(LineupIds.starter("a"), 115),
    );
    expect(choiceOf(renumbered, "a")).toBe("touched");

    const before = plainEdit(renumbered, on("a"));
    expect(choiceOf(before, "a")).toBe("touched");

    const later = applied(
      renumbered,
      on("a"),
      boundary + 1n,
      boundary + DAY_MS,
      plainCatalog,
    );
    expect(choiceOf(later, "a")).toBe("added");
  });

  // The edits raise a mark with `max`: the declaration order is the rank.
  it("theMarksAreRankedByDeclarationOrder", () => {
    expect([...VIEWER_CHOICES]).toEqual(["none", "touched", "added"]);
  });

  // Over many mixes of switched-on shelf starters whose scores may rise above the picks', the planner's own (unmarked,
  // not leaving) picks stay at the room: no addition ever takes a seat.
  it("noMixOfAdditionsEverReducesThePlannersOwnPicks", () => {
    const waiting = keys.slice(room);
    for (let seed = 0; seed < MIXES; seed++) {
      const random = new KotlinRandom(seed);
      const chosen = waiting.filter(() => random.nextBoolean());
      const raisedKeys = chosen.filter(() => random.nextBoolean());
      const raised: Record<string, number> = {};
      for (const k of raisedKeys) raised[k] = QUALIFYING_ITEMS * 3;
      let lineup = first();
      for (const key of chosen) lineup = edit(lineup, on(key));

      const next = plan(lineup, noon, boundary, library(raised));

      const own = next.channels.filter(
        (c) =>
          c.state === "on" &&
          c.leavesAtMs === null &&
          c.source.kind === "starter" &&
          c.viewerChoice === "none",
      ).length;
      expect({ seed, own }).toEqual({ seed, own: room });
    }
  });
});
