// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import { NO_EXTRAS, type Source } from "../../../rules/types";
import {
  NO_NAMES,
  SERVER,
  USER,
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
  planOf,
  withChannel,
} from "../../../testing/plannerFixtures";
import {
  createLineupChannel,
  customSource,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupPlanner } from "../lineupPlanner";
import { BAND_NUMBERS } from "../recipe";

// Ported from LineupPlannerNoNumberTest.kt (#798): a starter with no free number is "noNumber"; "belowCap" is left to the
// planner's stronger picks.

const own = ["a", "b"].map((k, i) => recipeOf(k, 110 + i));
const numbered = Array.from({ length: 6 }, (_, i) =>
  recipeOf(`n${i}`, 200 + i),
);
const catalog = testCatalog([...own, ...numbered]);
const library = libraryOf(
  new Map(catalog.recipes.map((r) => [r.key, QUALIFYING_ITEMS] as const)),
);

// The viewer's own channels hold every General number, so "a" and "b" find none free.
const held: LineupChannel[] = Array.from(
  {
    length: BAND_NUMBERS.general.last - BAND_NUMBERS.general.first + 1,
  },
  (_, i) => BAND_NUMBERS.general.first + i,
).map((number) =>
  createLineupChannel({
    id: channelId(`custom:${number}`),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: customSource(
      rules([{ kind: "genre", name: "none", extras: NO_EXTRAS } as Source]),
    ),
    onSinceMs: 0n,
  }),
);

function first(): Lineup {
  const lineup = LineupPlanner.plan(
    null,
    SERVER,
    USER,
    0,
    library,
    NO_NAMES,
    1_000n,
    nextDayStart(1_000n),
    { catalog, kept: held },
  );
  expect(lineup.finalised).toBe(true);
  return lineup;
}

describe("LineupPlanner no number", () => {
  it("theFirstChoiceGivesANumberlessStarterNoNumber", () => {
    const lineup = first();
    for (const key of ["a", "b"]) {
      expect({ key, state: channelOf(lineup, key).state }).toEqual({
        key,
        state: "shelf",
      });
      expect({ key, reason: channelOf(lineup, key).shelfReason }).toEqual({
        key,
        reason: "noNumber",
      });
    }
    expect(channelOf(lineup, "n0").state).toBe("on");
  });

  it("aRefreshGivesAnUntouchedNumberlessStarterNoNumberButAKeptOneItsHomedReason", () => {
    let prepared = withChannel(first(), "a", (c) =>
      copyChannel(c, { shelfReason: null }),
    );
    prepared = withChannel(prepared, "b", (c) =>
      copyChannel(c, { viewerChoice: "touched", shelfReason: null }),
    );

    const next = planOf(prepared, library, catalog, { nowMs: 9_000n });

    // untouched, no number
    expect(channelOf(next, "a").shelfReason).toBe("noNumber");
    // kept: the homing's reason
    expect(channelOf(next, "b").shelfReason).toBe("belowCap");
  });
});
