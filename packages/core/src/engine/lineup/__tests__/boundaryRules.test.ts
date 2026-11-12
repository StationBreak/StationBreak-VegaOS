// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { NO_EXTRAS, type ChannelRules } from "../../../rules/types";
import {
  NO_LIBRARY,
  NO_NAMES,
  SERVER,
  recipeOf,
} from "../../../testing/catalogFixtures";
import {
  starterSource,
  starterWithPrevious,
  type ChannelSourceStarter,
} from "../lineup";
import { isDayStart, rulesFor, withNewRules } from "../lineupRoll";
import { RecipeResolver } from "../recipeResolver";

// Ported from BoundaryRulesTest.kt: a change to what an unedited starter airs starts at the next day boundary (spec 23,
// D1, F2). Only the cases that call `withNewRules` and `rulesFor` directly are here. The others plan a lineup with
// `LineupPlanner.plan` or apply a `LineupEdit`, neither of which is ported; they come with those files. The last two
// tests are new: they pin `isDayStart` and the planner-free half of the first Kotlin test.

const DAY_MS = 86_400_000n;
const DAY_START_MS = 6n * 3_600_000n;
const noon = 12n * 3_600_000n;

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

/** The first broadcast-day start (06:00 at offset 0) after `t`. */
function nextDayStart(t: bigint): bigint {
  return (floorDiv(t - DAY_START_MS, DAY_MS) + 1n) * DAY_MS + DAY_START_MS;
}

const boundary = nextDayStart(noon);

function rulesOf(key: string): ChannelRules {
  return RecipeResolver.resolve(
    recipeOf(key, 110),
    SERVER,
    0,
    NO_NAMES,
    NO_LIBRARY,
  );
}

function genre(name: string): ChannelRules["sources"] {
  return [{ kind: "genre", name, extras: NO_EXTRAS }];
}

function starterOf(rules: ChannelRules): ChannelSourceStarter {
  return starterSource({ recipeKey: "alpha", edited: false, rules });
}

describe("BoundaryRules", () => {
  it("aSecondChangeBeforeTheBoundaryKeepsTheFirstPrevious", () => {
    // The planner half of the Kotlin test is not ported; this is its direct `withNewRules` tail.
    const old = rulesOf("alpha");
    // Back to the previous rules before the boundary: nothing is pending any more.
    const back = starterWithPrevious(
      starterOf({ ...old, sources: genre("one") }),
      old,
      boundary,
    );
    const reverted = withNewRules(back, old, noon, boundary);
    expect(reverted.previousRules).toBeNull();
    expect(reverted.rulesFromMs).toBeNull();
    // A different change while one is pending keeps the first previous rules and replaces the current ones.
    const twice = withNewRules(
      back,
      { ...old, sources: genre("two") },
      noon,
      boundary,
    );
    expect(twice.previousRules).toEqual(old);
    expect(twice.rules.sources).toEqual(genre("two"));
    expect(twice.rulesFromMs).toBe(boundary);
  });

  it("aChangeAfterTheBoundaryStartsAnotherOne", () => {
    const old = rulesOf("alpha");
    const first = starterWithPrevious(
      starterOf({ ...old, sources: genre("one") }),
      old,
      boundary,
    );
    const next = withNewRules(
      first,
      { ...old, sources: genre("two") },
      boundary + 1n,
      boundary + DAY_MS,
    );
    expect(next.previousRules?.sources).toEqual(genre("one"));
    expect(next.rulesFromMs).toBe(boundary + DAY_MS);
  });

  it("withNewRulesRequiresUnchangedTiming", () => {
    const old = rulesOf("alpha");
    const timed = { ...old, timing: { ...old.timing, blockLength: 3 } };
    expect(() => withNewRules(starterOf(old), timed, noon, boundary)).toThrow(
      new RangeError("New rules keep the current timing"),
    );
    const edited = starterSource({
      recipeKey: "alpha",
      edited: true,
      rules: old,
    });
    expect(() =>
      withNewRules(edited, { ...old, name: "Other" }, noon, boundary),
    ).toThrow(new RangeError("Only an unedited starter follows new rules"));
  });

  it("withNewRulesRequiresAFutureDayStartBoundary", () => {
    const old = rulesOf("alpha");
    const next = { ...old, sources: genre("other") };
    expect(() =>
      withNewRules(starterOf(old), next, boundary, boundary),
    ).toThrow(new RangeError("The boundary is after now"));
    expect(() =>
      withNewRules(starterOf(old), next, noon, boundary - 3_600_000n),
    ).toThrow(new RangeError("The boundary is a broadcast-day start"));
    expect(withNewRules(starterOf(old), next, noon, boundary).rulesFromMs).toBe(
      boundary,
    );
  });

  it("withNewRulesLeavesTheStarterAloneWhenNothingChanged", () => {
    const source = starterOf(rulesOf("alpha"));
    expect(withNewRules(source, source.rules, noon, boundary)).toBe(source);
    // No change needs no boundary: one that is past, or not a day start, is not checked.
    expect(withNewRules(source, source.rules, boundary, boundary)).toBe(source);
    expect(
      withNewRules(source, source.rules, noon, boundary - 3_600_000n),
    ).toBe(source);
  });

  it("aRulesChangeAppliesFromTheBoundary", () => {
    // The planner half is not ported; the days either side of the boundary read as the Kotlin test expects.
    const old = rulesOf("alpha");
    const starter = withNewRules(
      starterOf(old),
      { ...old, sources: genre("other") },
      noon,
      boundary,
    );
    expect(rulesFor(starter, boundary - 1n)).toEqual(old);
    expect(rulesFor(starter, boundary).sources).toEqual(genre("other"));
    expect(starter.rulesFromMs).toBe(boundary);
    expect(starter.previousRules).toEqual(old);
  });

  it("aDayStartIsAWholeEpochFromTheBroadcastDayStart", () => {
    const rules = rulesOf("alpha");
    expect(isDayStart(rules, DAY_START_MS)).toBe(true);
    expect(isDayStart(rules, boundary)).toBe(true);
    // Before the epoch's origin: a floor modulo, not a truncated one.
    expect(isDayStart(rules, DAY_START_MS - DAY_MS)).toBe(true);
    expect(isDayStart(rules, boundary + 1n)).toBe(false);
    expect(isDayStart(rules, DAY_START_MS - 1n)).toBe(false);
    // A fixed offset moves the start with it.
    const east: ChannelRules = {
      ...rules,
      timing: {
        ...rules.timing,
        broadcastDay: { ...rules.timing.broadcastDay, utcOffsetMinutes: 60 },
      },
    };
    expect(isDayStart(east, DAY_START_MS - 3_600_000n)).toBe(true);
    expect(isDayStart(east, DAY_START_MS)).toBe(false);
  });
});
