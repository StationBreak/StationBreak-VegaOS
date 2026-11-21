// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import type { RuleSnapshot } from "../../../model/types";
import { NO_EXTRAS, type Source } from "../../../rules/types";
import {
  NO_NAMES,
  SERVER,
  USER,
  copyRecipe,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import { rules } from "../../../testing/curationFixtures";
import {
  QUALIFYING_ITEMS,
  channelOf,
  copyChannel,
  libraryOf,
  nextDayStart,
  onKeys,
  planOf,
  starterOf,
  withChannel,
} from "../../../testing/plannerFixtures";
import {
  createLineup,
  createLineupChannel,
  customSource,
  starterSource,
  LineupIds,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupDefaults } from "../lineupDefaults";
import {
  LineupEdits,
  setNumberEdit,
  switchOnEdit,
  type LineupEdit,
} from "../lineupEdits";
import { LineupPlanner } from "../lineupPlanner";
import type { Recipe, StarterCatalogView } from "../recipe";
import type { Theme } from "../theme";

// Ported from LineupPlannerSeatRuleTest.kt (the seat rule, #785, ADR-0023): the planner's own picks are capped at
// `PLANNER_PICKS`; a channel it would not have picked (custom, edited, opt-in, a pinned starter outside the top) costs
// no seat.

const STARTERS = 55;
const FIVE = 5;
const noon = 12n * 3_600_000n;
const boundary = nextDayStart(noon);

const EMPTY_THEME: Theme = {
  anchors: [],
  themeStudios: [],
  format: null,
  animeOnly: false,
};

function themed(recipe: Recipe): Recipe {
  return copyRecipe(recipe, { ordering: "curated", theme: EMPTY_THEME });
}

// 55 starters that each fill alone in a genre of their own; ties go to the lower number, so r00..r47 are the top.
const keys = Array.from(
  { length: STARTERS },
  (_, i) => `r${String(i).padStart(2, "0")}`,
);
const recipes = keys.map((k, i) => themed(recipeOf(k, 110 + i)));
const selecting = (all: readonly Recipe[]): StarterCatalogView =>
  testCatalog(all, { selectsByIdentity: true });
const catalog = selecting(recipes);

function fillsOf(extra: Record<string, number> = {}): Map<string, number> {
  const out = new Map<string, number>(keys.map((k) => [k, QUALIFYING_ITEMS]));
  for (const [k, v] of Object.entries(extra)) out.set(k, v);
  return out;
}

const library: RuleSnapshot = libraryOf(fillsOf());
const picks = keys.slice(0, LineupDefaults.PLANNER_PICKS);
const waiting = keys.slice(LineupDefaults.PLANNER_PICKS);

function first(): Lineup {
  const lineup = planOf(null, library, catalog);
  expect(lineup.finalised).toBe(true);
  return lineup;
}

function replan(
  lineup: Lineup,
  snapshot: RuleSnapshot = library,
  c: StarterCatalogView = catalog,
): Lineup {
  return planOf(lineup, snapshot, c, { nowMs: noon, boundaryMs: boundary });
}

function edit(
  lineup: Lineup,
  change: LineupEdit,
  c: StarterCatalogView = catalog,
): Lineup {
  const outcome = LineupEdits.apply(lineup, change, noon, boundary, c);
  if (outcome.kind !== "applied") throw new Error(`refused: ${outcome.kind}`);
  return outcome.lineup;
}

function custom(n: number): LineupChannel {
  return createLineupChannel({
    id: channelId(`custom:${n}`),
    defaultNumber: null,
    numberOverride: 600 + n,
    nameOverride: null,
    state: "on",
    source: customSource(
      rules([{ kind: "genre", name: "none", extras: NO_EXTRAS }] as Source[]),
    ),
    onSinceMs: 0n,
  });
}

function withCustoms(lineup: Lineup, count: number): Lineup {
  return createLineup({
    ...lineup,
    channels: [
      ...lineup.channels,
      ...Array.from({ length: count }, (_, i) => custom(i)),
    ],
  });
}

// On the air and not leaving.
function staying(lineup: Lineup, key: string): boolean {
  const channel = channelOf(lineup, key);
  return channel.state === "on" && channel.leavesAtMs === null;
}

function starting(lineup: Lineup, key: string): boolean {
  const channel = channelOf(lineup, key);
  return channel.state === "on" && channel.onSinceMs === boundary;
}

// Every channel on the air that is not leaving.
function onCount(lineup: Lineup): number {
  return lineup.channels.filter(
    (c) => c.state === "on" && c.leavesAtMs === null,
  ).length;
}

function lateRecipe(): Recipe {
  return themed(recipeOf("late", 520, { optIn: true }));
}

describe("LineupPlanner seat rule", () => {
  it("aFullLineupHoldsThePlannersPicksAndBothLeftovers", () => {
    const lineup = first();
    expect(onKeys(lineup)).toEqual(new Set([...picks, "kids-odds", "odds"]));
    for (const key of waiting) {
      expect({ key, reason: channelOf(lineup, key).shelfReason }).toEqual({
        key,
        reason: "belowCap",
      });
    }
  });

  it("switchingOnFiveShelfStartersShelvesNoneOfThePlannersPicksAtTheBoundary", () => {
    let lineup = first();
    for (const key of waiting.slice(0, FIVE)) {
      lineup = edit(lineup, switchOnEdit(LineupIds.starter(key)));
    }

    const next = replan(lineup);

    for (const key of picks) {
      expect({ key, staying: staying(next, key) }).toEqual({
        key,
        staying: true,
      });
      expect(channelOf(next, key).shelfReason).toBeNull();
    }
    // The viewer's own stay, outside the top.
    for (const key of waiting.slice(0, FIVE)) {
      expect({ key, staying: staying(next, key) }).toEqual({
        key,
        staying: true,
      });
    }
    expect(onCount(next)).toBe(LineupDefaults.PLANNER_PICKS + FIVE + 2);
    expect(next).toEqual(lineup);
  });

  it("aCustomChannelShelvesNoneOfThePlannersPicks", () => {
    const next = replan(withCustoms(first(), FIVE));

    for (const key of picks) expect(staying(next, key)).toBe(true);
    expect(onCount(next)).toBe(LineupDefaults.PLANNER_PICKS + FIVE + 2);
    // Even a great many of them.
    const crowded = replan(withCustoms(first(), LineupDefaults.CAP * 2));
    for (const key of picks) expect(staying(crowded, key)).toBe(true);
  });

  it("renumberingOrSwappingPicksInsideTheTopLeavesTheOnCountUnchanged", () => {
    const before = first();
    const renumbered = edit(
      before,
      setNumberEdit(LineupIds.starter("r10"), 180),
    );
    const r12 = channelOf(before, "r12");
    const swapped = edit(
      renumbered,
      setNumberEdit(
        LineupIds.starter("r11"),
        r12.numberOverride ?? (r12.defaultNumber as number),
        LineupIds.starter("r12"),
      ),
    );
    expect(channelOf(swapped, "r10").chosenByViewer).toBe(true);
    expect(channelOf(swapped, "r11").chosenByViewer).toBe(true);

    const next = replan(swapped);

    expect(onCount(next)).toBe(onCount(before));
    expect(onKeys(next)).toEqual(onKeys(before));
    for (const key of picks) expect(staying(next, key)).toBe(true);
    for (const key of waiting) {
      expect(channelOf(next, key).shelfReason).toBe("belowCap");
    }
  });

  // A lineup the older rule left (five picks shelved for five channels that took seats) grows at the first boundary
  // after the update by exactly those five: two custom, one edited, one opt-in and one outside-top pinned channel.
  it("theFirstBoundaryAfterTheUpdateGrowsTheLineupByExactlyTheChannelsThatCostNoSeat", () => {
    const withLate = selecting([...recipes, lateRecipe()]);
    const snapshot = libraryOf(fillsOf({ late: QUALIFYING_ITEMS }));
    let lineup = planOf(null, snapshot, withLate);
    lineup = withCustoms(lineup, 2);
    lineup = edit(
      lineup,
      switchOnEdit(LineupIds.starter("late"), true),
      withLate,
    );
    lineup = edit(
      lineup,
      switchOnEdit(LineupIds.starter(waiting[0] as string)),
      withLate,
    );
    lineup = withChannel(lineup, waiting[1] as string, (c) =>
      copyChannel(c, {
        state: "on",
        source: starterSource({ ...starterOf(c), edited: true }),
        onSinceMs: 0n,
      }),
    );
    // The older rule: five of the picks left for them.
    const gone = picks.slice(-FIVE);
    for (const key of gone) {
      lineup = withChannel(lineup, key, (c) =>
        copyChannel(c, { state: "shelf", shelfReason: "belowCap" }),
      );
    }
    const before = lineup.channels.filter((c) => c.state === "on").length;

    const next = replan(lineup, snapshot, withLate);

    for (const key of gone) {
      expect({ key, starting: starting(next, key) }).toEqual({
        key,
        starting: true,
      });
    }
    expect(next.channels.filter((c) => c.state === "on").length).toBe(
      before + FIVE,
    );
    for (const key of picks.filter((k) => !gone.includes(k))) {
      expect(staying(next, key)).toBe(true);
    }
  });

  it("anOptInPinAlwaysSitsOnTopAndTakesNoSeat", () => {
    // The opt-in starter fills far more than any pick would, so it would head the order if it were ranked.
    const withLate = selecting([...recipes, lateRecipe()]);
    const snapshot = libraryOf(fillsOf({ late: QUALIFYING_ITEMS * 3 }));
    const lineup = edit(
      planOf(null, snapshot, withLate),
      switchOnEdit(LineupIds.starter("late"), true),
      withLate,
    );

    const next = replan(lineup, snapshot, withLate);

    expect(staying(next, "late")).toBe(true);
    for (const key of picks) expect(staying(next, key)).toBe(true);
    expect(onCount(next)).toBe(LineupDefaults.PLANNER_PICKS + 1 + 2);
  });

  it("aResetWithKeptCustomChannelsAndTheNextBoundaryAgree", () => {
    const kept = Array.from({ length: FIVE }, (_, i) => custom(i));
    const boundaryMs = nextDayStart(1_000n);
    const reset = LineupPlanner.plan(
      null,
      SERVER,
      USER,
      0,
      library,
      NO_NAMES,
      1_000n,
      boundaryMs,
      { catalog, kept },
    );

    expect(reset.channels.filter((c) => c.state === "on").length).toBe(
      LineupDefaults.PLANNER_PICKS + FIVE + 2,
    );
    for (const key of picks) expect(channelOf(reset, key).state).toBe("on");

    const next = planOf(reset, library, catalog, {
      nowMs: noon,
      boundaryMs: boundary,
    });
    expect(next).toEqual(reset);
  });

  // A starter the viewer switched on takes titles in the homing as any other: here an opt-in one holds every title a
  // pick would air, so the pick is too thin to stay, and goes to the shelf with that reason.
  it("aSwitchOnThatThinsAPlannersPickBelowQualifyingShelvesThatPickAsTooThin", () => {
    const shared = themed(
      recipeOf("shared", 105, {
        optIn: true,
        sources: [{ kind: "genre", name: "r00", extras: NO_EXTRAS }],
      }),
    );
    const withShared = selecting([...recipes, shared]);
    const lineup = edit(
      planOf(null, library, withShared),
      switchOnEdit(LineupIds.starter("shared"), true),
      withShared,
    );
    expect(staying(lineup, "r00")).toBe(true);

    const next = replan(lineup, library, withShared);

    expect(staying(next, "shared")).toBe(true);
    expect(channelOf(next, "r00").leavesAtMs).toBe(boundary);
    expect(channelOf(next, "r00").shelfReason).toBe("tooThin");
    expect(staying(next, "r00")).toBe(false);
    // The seat it had goes to the next best starter, from the boundary.
    expect(starting(next, waiting[0] as string)).toBe(true);
  });
});
