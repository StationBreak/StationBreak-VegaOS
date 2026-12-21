// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// The move marker (ADR-0034): custom channels and edited starters move to format 7 for days after it. Ported from
// MoveMarkerTest.kt.

import type { ChannelRules } from "../../../rules/types";
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import {
  channelOf,
  libraryOf,
  planOf,
  QUALIFYING_ITEMS,
  starterOf,
  withChannel,
} from "../../../testing/plannerFixtures";
import { lineupDayInputs } from "../dayInputs";
import {
  copyLineupChannel,
  customSource,
  starterSource,
  type Lineup,
} from "../lineup";
import { rolled, rulesFor } from "../lineupRoll";
import { movedFor, rulesAt } from "../moveMarker";

const base = testCatalog(
  ["alpha", "bravo"].map((key, i) => recipeOf(key, 110 + i * 10)),
);
const library = libraryOf(
  new Map(base.recipes.map((r) => [r.key, QUALIFYING_ITEMS])),
);
const planned: Lineup = planOf(null, library, base);

// Days start at 06:00 at offset 0.
const HOUR = 3_600_000n;
const FIRST_START = 16n * HOUR;
const NEXT_DAY_START = 30n * HOUR;

const atVersion = (version: number): ChannelRules => ({
  ...starterOf(channelOf(planned, "alpha")).rules,
  formatVersion: version,
});

const withSource = (
  source: ReturnType<typeof customSource | typeof starterSource>,
): Lineup =>
  withChannel(planned, "alpha", (c) => copyLineupChannel(c, { source }));

const custom = (version: number): Lineup =>
  withSource(customSource(atVersion(version)));

function versionOf(lineup: Lineup): number {
  const source = channelOf(lineup, "alpha").source;
  if (source.kind !== "custom") throw new Error("not custom");
  return source.rules.formatVersion;
}

// A file with a dormant v1 `filters` fails the move test.
const dormant = (): ChannelRules => ({
  ...atVersion(1),
  extras: new Map([["filters", null]]),
});

describe("MoveMarker", () => {
  it("aCustomChannelHoldsItsFileUntilTheNextDayStart", () => {
    const lineup = custom(5);
    expect(rolled(lineup, FIRST_START, FIRST_START)).toBe(lineup);
    expect(rolled(lineup, NEXT_DAY_START - 1n, FIRST_START)).toBe(lineup);
    expect(versionOf(rolled(lineup, NEXT_DAY_START, FIRST_START))).toBe(7);
    const afternoon = NEXT_DAY_START + 20n * HOUR;
    expect(versionOf(rolled(lineup, afternoon, FIRST_START))).toBe(7);
  });

  it("theDayThatStartsAtTheMarkerKeepsItsVersionAndNoMarkerMovesNothing", () => {
    const lineup = custom(5);
    expect(rolled(lineup, NEXT_DAY_START, NEXT_DAY_START)).toBe(lineup);
    expect(rolled(lineup, NEXT_DAY_START)).toBe(lineup);
  });

  it("theDayFunctionIsPureInTheMarkerAndTheDay", () => {
    const rules = atVersion(5);
    const source = customSource(rules);
    expect(movedFor(FIRST_START, rules, 6n * HOUR)).toBe(rules);
    expect(movedFor(FIRST_START, rules, FIRST_START)).toBe(rules);
    expect(movedFor(FIRST_START, rules, NEXT_DAY_START).formatVersion).toBe(7);
    expect(movedFor(null, rules, NEXT_DAY_START)).toBe(rules);
    expect(rulesAt(FIRST_START, source, NEXT_DAY_START)?.formatVersion).toBe(7);
    expect(rulesAt(FIRST_START, source, 6n * HOUR)).toBe(rules);
  });

  it("everyVersionFrom1To6MovesOnceAndASecondRollChangesNothing", () => {
    for (let version = 1; version <= 6; version++) {
      const moved = rolled(custom(version), NEXT_DAY_START, FIRST_START);
      expect(versionOf(moved)).toBe(7);
      expect(rolled(moved, NEXT_DAY_START, FIRST_START)).toBe(moved);
    }
  });

  it("aFileThatFailsTheMoveTestStaysPut", () => {
    const rules = dormant();
    const lineup = withSource(customSource(rules));
    expect(rolled(lineup, NEXT_DAY_START, FIRST_START)).toBe(lineup);
    expect(movedFor(FIRST_START, rules, NEXT_DAY_START)).toBe(rules);
  });

  it("anEditedStarterMovesItsRulesAndLeavesPreviousRulesAlone", () => {
    const old = atVersion(4);
    const lineup = withSource(
      starterSource({
        recipeKey: "alpha",
        edited: true,
        rules: {
          ...atVersion(5),
          sources: [{ kind: "genre", name: "x", extras: new Map() }],
        },
        previousRules: old,
        rulesFromMs: NEXT_DAY_START + 24n * HOUR,
      }),
    );
    const moved = starterOf(
      channelOf(rolled(lineup, NEXT_DAY_START, FIRST_START), "alpha"),
    );
    expect(moved.rules.formatVersion).toBe(7);
    expect(moved.previousRules).toBe(old);
  });

  it("anUneditedStarterIsNeverMovedByTheMarker", () => {
    const starter = starterOf(channelOf(planned, "alpha"));
    const lineup = withSource(
      starterSource({ ...starter, rules: atVersion(5) }),
    );
    expect(rolled(lineup, NEXT_DAY_START, FIRST_START)).toBe(lineup);
  });

  it("aKeeperAt5KeepsItsV5DayAfterTheCatalogBump", () => {
    const starter = starterOf(channelOf(planned, "alpha"));
    const v5 = withSource(starterSource({ ...starter, rules: atVersion(5) }));
    const noon = 12n * HOUR;
    const next = planOf(
      v5,
      library,
      testCatalog(base.recipes, { version: 2 }),
      { nowMs: noon, boundaryMs: NEXT_DAY_START },
    );
    const after = starterOf(channelOf(next, "alpha"));
    expect(rulesFor(after, noon).formatVersion).toBe(5);
    expect(rulesFor(after, NEXT_DAY_START).formatVersion).toBe(7);
  });

  it("theDayInputsHoldTheMarker", () => {
    expect(lineupDayInputs(custom(5), null, base, FIRST_START)).not.toBe(
      lineupDayInputs(custom(5), null, base),
    );
  });
});
