// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  NO_EXTRAS,
  checkChannelRules,
  type ChannelRules,
} from "../../../rules/types";
import {
  NO_LIBRARY,
  NO_NAMES,
  SERVER,
  copyRecipe,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import {
  DAY_MS,
  DAY_START_MS,
  QUALIFYING_ITEMS,
  channelOf,
  copyChannel,
  libraryOf,
  nextDayStart,
  planOf,
  starterOf as starterOfChannel,
  withChannel,
} from "../../../testing/plannerFixtures";
import {
  createLineup,
  LineupIds,
  starterSource,
  starterWithPrevious,
  type ChannelSourceStarter,
  type Lineup,
  type LineupChannel,
  type StarterInput,
} from "../lineup";
import { LineupDefaults } from "../lineupDefaults";
import { LineupEdits, switchOffEdit, switchOnEdit } from "../lineupEdits";
import { isDayStart, rulesFor, withNewRules } from "../lineupRoll";
import type { Recipe, StarterCatalogView } from "../recipe";
import { RecipeResolver } from "../recipeResolver";

// Ported from BoundaryRulesTest.kt: a change to what an unedited starter airs starts at the next day boundary (spec 23,
// D1, F2). The last test is new: it pins `isDayStart`.

const noon = 12n * 3_600_000n;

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

const keys = ["alpha", "bravo", "charlie", "delta", "echo"];
const base = testCatalog(keys.map((k, i) => recipeOf(k, 110 + i * 10)));

function fills(catalog: StarterCatalogView): Map<string, number> {
  return new Map(
    catalog.recipes.map((r) => [r.key, QUALIFYING_ITEMS] as const),
  );
}

function first(): Lineup {
  const lineup = planOf(null, libraryOf(fills(base)), base);
  expect(lineup.finalised).toBe(true);
  return lineup;
}

// A newer catalog whose "alpha" recipe is about another genre: the planner resolves it again.
function changed(genreName = "other"): StarterCatalogView {
  return testCatalog(
    base.recipes.map((r) =>
      r.key === "alpha"
        ? recipeOf("alpha", 110, {
            sources: [{ kind: "genre", name: genreName, extras: NO_EXTRAS }],
          })
        : r,
    ),
    { version: 2 },
  );
}

function replan(
  lineup: Lineup,
  catalog: StarterCatalogView,
  nowMs: bigint = noon,
  boundaryMs: bigint = boundary,
): Lineup {
  return planOf(lineup, libraryOf(fills(catalog)), catalog, {
    nowMs,
    boundaryMs,
  });
}

function startersOf(lineup: Lineup): ChannelSourceStarter[] {
  return lineup.channels.flatMap((c) =>
    c.source.kind === "starter" ? [c.source] : [],
  );
}

// The Kotlin `LineupChannel.copy(source = ...)` of a starter.
function withSource(
  channel: LineupChannel,
  source: ChannelSourceStarter,
): LineupChannel {
  return copyChannel(channel, { source });
}

function copyStarter(
  source: ChannelSourceStarter,
  changes: Partial<StarterInput>,
): ChannelSourceStarter {
  return starterSource({ ...source, ...changes });
}

// The number of starters the viewer switches on: fixed at 95 as the reference fixes it (its catalog's size when the test was
// written). It must exceed the keeper bound (asserted below) and the numbers 101 + n must stay clear of Odds & Ends (199), so it
// no longer follows the catalog's size (109 since catalog 31).
const VIEWER_ON = 95;

describe("BoundaryRules", () => {
  it("aRulesChangeAppliesFromTheBoundary", () => {
    const lineup = first();
    const old = starterOfChannel(channelOf(lineup, "alpha")).rules;
    const next = replan(lineup, changed());
    const starter = starterOfChannel(channelOf(next, "alpha"));
    expect(rulesFor(starter, boundary - 1n)).toEqual(old);
    expect(rulesFor(starter, boundary).sources).toEqual(genre("other"));
    expect(starter.rulesFromMs).toBe(boundary);
    expect(starter.previousRules).toEqual(old);
  });

  it("aSecondChangeBeforeTheBoundaryKeepsTheFirstPrevious", () => {
    const lineup = first();
    const old = starterOfChannel(channelOf(lineup, "alpha")).rules;
    const once = replan(lineup, changed("one"));
    const twice = replan(
      once,
      testCatalog(changed("two").recipes, { version: 3 }),
      noon + 1_000n,
    );
    const starter = starterOfChannel(channelOf(twice, "alpha"));
    expect(starter.previousRules).toEqual(old);
    expect(starter.rules.sources).toEqual(genre("two"));
    expect(starter.rulesFromMs).toBe(boundary);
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
    const direct = withNewRules(
      back,
      { ...old, sources: genre("two") },
      noon,
      boundary,
    );
    expect(direct.previousRules).toEqual(old);
    expect(direct.rules.sources).toEqual(genre("two"));
    expect(direct.rulesFromMs).toBe(boundary);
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

  it("unchangedRulesSetNoBoundary", () => {
    const lineup = first();
    const next = replan(lineup, testCatalog(base.recipes, { version: 2 }));
    for (const channel of next.channels) {
      if (channel.source.kind !== "starter") continue;
      expect(channel.source.previousRules).toBeNull();
      expect(channel.source.rulesFromMs).toBeNull();
    }
    expect(next.curationBasis).toBeNull();
  });

  it("thePlannerUsesTheBoundaryItIsGiven", () => {
    const given = 3n * DAY_MS + DAY_START_MS;
    const next = replan(first(), changed(), noon, given);
    expect(starterOfChannel(channelOf(next, "alpha")).rulesFromMs).toBe(given);
    // A starter the selection drops leaves at the boundary given (a themed catalog; "alpha" is empty now).
    const themed = testCatalog(
      base.recipes.map((r) =>
        copyRecipe(r, {
          ordering: "curated",
          theme: {
            anchors: [],
            themeStudios: [],
            format: null,
            animeOnly: false,
          },
        }),
      ),
    );
    const lineup = planOf(null, libraryOf(fills(themed)), themed);
    const emptied = libraryOf(new Map([...fills(themed), ["alpha", 0]]));
    const dropped = planOf(lineup, emptied, themed, {
      nowMs: noon,
      boundaryMs: given,
    });
    expect(channelOf(dropped, "alpha").leavesAtMs).toBe(given);
  });

  // The viewer can switch on past the keeper bound; the file is sized for LineupDefaults.KEEPER_COPIES previous copies.
  // Only the first KEEPER_COPIES switched-on starters by number (override, else default; then recipe key) keep previous
  // rules.
  it("withMoreThanTheKeeperBoundOnOnlyTheLowestNumberedKeepPreviousRules", () => {
    const recipes = Array.from({ length: VIEWER_ON }, (_, i) =>
      recipeOf(`r${String(i).padStart(2, "0")}`, 101 + i),
    );
    const catalog = testCatalog(recipes);
    const fillMap = new Map(
      recipes.map((r) => [r.key, QUALIFYING_ITEMS] as const),
    );
    const firstPlan = planOf(null, libraryOf(fillMap), catalog);
    // Every starter switched on by the viewer; the last one renumbered to 100, so it sorts first.
    const lastId = `starter:${(recipes[recipes.length - 1] as { key: string }).key}`;
    const allOn = createLineup({
      ...firstPlan,
      channels: firstPlan.channels.map((c) => {
        if (c.source.kind !== "starter") return c;
        const on = copyChannel(c, { state: "on", viewerChoice: "touched" });
        return c.id.value === lastId
          ? copyChannel(on, { numberOverride: 100 })
          : on;
      }),
    });
    const starters = allOn.channels.filter((c) => c.source.kind === "starter");
    expect(starters.filter((c) => c.state === "on").length).toBe(VIEWER_ON);
    // The test needs far more starters on than the keeper bound, or it proves nothing.
    expect(VIEWER_ON).toBeGreaterThan(LineupDefaults.KEEPER_COPIES);
    const numberOf = (c: LineupChannel): number =>
      (c.numberOverride ?? c.defaultNumber) as number;
    const lowest = new Set(
      [...starters]
        .sort((a, b) => numberOf(a) - numberOf(b))
        .slice(0, LineupDefaults.KEEPER_COPIES)
        .map((c) => c.id.value),
    );
    expect(lowest.has(lastId)).toBe(true);

    // A same-day re-resolve of every starter.
    const genreNew = genre("new");
    const v2 = testCatalog(
      recipes.map((r) => recipeOf(r.key, r.number, { sources: genreNew })),
      { version: 2 },
    );
    const next = replan(allOn, v2);
    const kept = next.channels.filter(
      (c) => c.source.kind === "starter" && c.source.previousRules !== null,
    );
    expect(new Set(kept.map((c) => c.id.value))).toEqual(lowest);
    // "every starter takes the new rules"
    for (const s of startersOf(next)) expect(s.rules.sources).toEqual(genreNew);

    // Every plan drops previous rules beyond the keeper bound, even one that resolves nothing again.
    const stale = rulesOf("r00");
    const allStale = createLineup({
      ...allOn,
      channels: allOn.channels.map((c) =>
        c.source.kind === "starter"
          ? withSource(c, starterWithPrevious(c.source, stale, boundary))
          : c,
      ),
    });
    const quiet = planOf(
      allStale,
      libraryOf(fillMap, { collectionsSynced: false }),
      catalog,
      { nowMs: noon, boundaryMs: boundary },
    );
    const stillKept = quiet.channels.filter(
      (c) => c.source.kind === "starter" && c.source.previousRules !== null,
    );
    expect(new Set(stillKept.map((c) => c.id.value))).toEqual(lowest);
    // A plan with nothing to drop keeps each starter the same instance.
    const again = planOf(
      quiet,
      libraryOf(fillMap, { collectionsSynced: false }),
      catalog,
      { nowMs: noon, boundaryMs: boundary },
    );
    quiet.channels.forEach((before, i) => {
      if (before.source.kind === "starter") {
        expect(again.channels[i]).toBe(before);
      }
    });
  });

  it("aShelvedStarterSwitchedOnTakesItsNewRulesAtOnce", () => {
    const shelved = withChannel(first(), "alpha", (c) =>
      copyChannel(c, { state: "shelf" }),
    );
    const catalog = changed("bravo");
    const next = channelOf(replan(shelved, catalog), "alpha");
    expect(next.state).toBe("on");
    const nextStarter = starterOfChannel(next);
    expect(nextStarter.previousRules).toBeNull();
    expect(nextStarter.rulesFromMs).toBeNull();
    expect(rulesFor(nextStarter, noon).sources).toEqual(genre("bravo"));
    // A starter that stays on keeps today's rules until the boundary.
    const stays = starterOfChannel(
      channelOf(replan(first(), catalog), "alpha"),
    );
    expect(stays.rulesFromMs).toBe(boundary);
  });

  // The lineup file is sized for the keepers' previous copies (`STARTER_RULES_BUDGET_BYTES`): a re-resolve over a full
  // shelf leaves previous rules on switched-on starters, and on hidden ones (the leftovers withhold their pools under
  // their rules for the day, Task 23), never on a starter that waits on the shelf.
  it("aReResolveLeavesPreviousRulesOnlyOnSwitchedOnAndWithholdingStarters", () => {
    const firstPlan = first();
    const stale = starterOfChannel(channelOf(firstPlan, "alpha")).rules;

    // Bravo waits on the shelf with no number (so it is not switched on), charlie and delta are hidden; each still
    // carries previous rules from earlier in the day, as a starter switched off after a re-resolve does.
    const staleAs = (channel: LineupChannel, state: LineupChannel["state"]) =>
      copyChannel(channel, {
        state,
        source: starterWithPrevious(starterOfChannel(channel), stale, boundary),
      });
    let lineup = withChannel(firstPlan, "bravo", (c) =>
      copyChannel(staleAs(c, "shelf"), { defaultNumber: null }),
    );
    lineup = withChannel(lineup, "charlie", (c) => staleAs(c, "userHidden"));
    lineup = withChannel(lineup, "delta", (c) => staleAs(c, "userHidden"));
    const genreNew = genre("new");
    const catalog = testCatalog(
      base.recipes.map((r) => recipeOf(r.key, r.number, { sources: genreNew })),
      { version: 2 },
    );

    const next = replan(lineup, catalog);

    for (const channel of next.channels) {
      if (channel.source.kind !== "starter") continue;
      // `${channel.id.value} has them`
      expect(channel.source.rules.sources).toEqual(genreNew);
    }
    // "a starter on the air waits for the boundary"
    expect(starterOfChannel(channelOf(next, "alpha")).rulesFromMs).toBe(
      boundary,
    );
    const bravo = starterOfChannel(channelOf(next, "bravo"));
    // "a shelved starter airs and withholds nothing: it takes them now"
    expect(bravo.previousRules).toBeNull();
    expect(bravo.rulesFromMs).toBeNull();
    for (const key of ["charlie", "delta"]) {
      const hidden = starterOfChannel(channelOf(next, key));
      // `${key} withholds today what it withheld before`
      expect(rulesFor(hidden, noon)).toEqual(stale);
      expect(hidden.rulesFromMs).toBe(boundary);
    }
    const notOn = next.channels.filter(
      (c) => c.state !== "on" && c.source.kind === "starter",
    );
    expect(
      new Set(notOn.map((c) => c.id.value.slice(c.id.value.indexOf(":") + 1))),
    ).toEqual(new Set(["bravo", "charlie", "delta"]));
    // A plan that resolves nothing again (no newer catalog; a hidden starter is not re-hinted) keeps them.
    const quiet = replan(lineup, testCatalog(base.recipes, { version: 1 }));
    expect(starterOfChannel(channelOf(quiet, "charlie")).previousRules).toEqual(
      stale,
    );
    expect(starterOfChannel(channelOf(quiet, "delta")).previousRules).toEqual(
      stale,
    );
    expect(
      starterOfChannel(channelOf(quiet, "bravo")).previousRules,
    ).toBeNull();
  });

  it("backToBackAndResetApplyAtOnce", () => {
    const lineup = first();
    const old = withChannel(lineup, "alpha", (c) => {
      const source = starterOfChannel(c);
      return withSource(
        c,
        copyStarter(source, {
          rules: {
            ...source.rules,
            timing: { ...source.rules.timing, alignToGrid: null },
          },
        }),
      );
    });
    const fixed = starterOfChannel(
      channelOf(
        replan(old, testCatalog(base.recipes, { version: 1 })),
        "alpha",
      ),
    );
    expect(fixed.rules.timing.alignToGrid).toBe(false);
    expect(fixed.previousRules).toBeNull();
    // A reset plans from nothing: no starter carries previous rules.
    const pending = replan(lineup, changed());
    expect(
      starterOfChannel(channelOf(pending, "alpha")).previousRules,
    ).not.toBeNull();
    const reset = planOf(null, libraryOf(fills(changed())), changed(), {
      nowMs: noon,
      boundaryMs: boundary,
    });
    expect(startersOf(reset).every((s) => s.previousRules === null)).toBe(true);
  });

  it("switchOnClearsLeavesAt", () => {
    const lineup = withChannel(first(), "alpha", (c) =>
      copyChannel(c, { leavesAtMs: boundary, shelfReason: "belowCap" }),
    );
    const outcome = LineupEdits.apply(
      lineup,
      switchOnEdit(LineupIds.starter("alpha")),
      noon,
      boundary,
      base,
    );
    expect(outcome.kind).toBe("applied");
    const alpha = channelOf((outcome as { lineup: Lineup }).lineup, "alpha");
    expect(alpha.leavesAtMs).toBeNull();
    expect(alpha.shelfReason).toBeNull();
    expect(alpha.state).toBe("on");
    expect(alpha.chosenByViewer).toBe(true);
  });

  it("anOnSetChangeRecordsTheBasisAtTheBoundary", () => {
    const curated: ChannelRules["ordering"] = {
      mode: "curated",
      caps: null,
      repeatGapMinutes: null,
      pairUpToMinutes: null,
      extras: NO_EXTRAS,
    };
    const lineup = withChannel(first(), "alpha", (c) => {
      const starter = starterOfChannel(c);
      const rules: ChannelRules = {
        ...starter.rules,
        formatVersion: 3,
        ordering: curated,
      };
      checkChannelRules(rules);
      return withSource(c, copyStarter(starter, { rules }));
    });
    const off = LineupEdits.apply(
      lineup,
      switchOffEdit(LineupIds.starter("alpha")),
      noon,
      boundary,
      base,
    );
    expect(off.kind).toBe("applied");
    const basis = (off as { lineup: Lineup }).lineup.curationBasis;
    expect(basis).toEqual({
      fromMs: boundary,
      on: new Set([LineupIds.starter("alpha")]),
      household: true,
    });
    // A switch that leaves the on-set alone records nothing.
    const plain = LineupEdits.apply(
      first(),
      switchOffEdit(LineupIds.starter("bravo")),
      noon,
      boundary,
      base,
    );
    expect(plain.kind).toBe("applied");
    expect((plain as { lineup: Lineup }).lineup.curationBasis).toBeNull();
  });

  // ADR-0026 and Task 6: a starter with a studio source, stored at 4 or at 3, is resolved again (a newer catalog)
  // at 5, as a new resolve writes it whatever the format 4 gate says: never lower than the 4 it said.
  it("aReResolveWritesAStudioStarterThatSays4At7", () => {
    const studios: ChannelRules["sources"] = [
      { kind: "genre", name: "other", extras: NO_EXTRAS },
      { kind: "studio", name: "Studio A", extras: NO_EXTRAS },
    ];
    const catalog = testCatalog(
      base.recipes.map((r) =>
        r.key === "alpha" ? recipeOf("alpha", 110, { sources: studios }) : r,
      ),
      { version: 2 },
    );
    for (const stored of [3, 4]) {
      const lineup = withChannel(first(), "alpha", (c) => {
        const studio: ChannelRules["sources"] = [
          { kind: "studio", name: "Studio A", extras: NO_EXTRAS },
        ];
        const source = starterOfChannel(c);
        const rules: ChannelRules = {
          ...source.rules,
          formatVersion: stored,
          sources: studio,
        };
        return withSource(c, copyStarter(source, { rules }));
      });
      const starter = starterOfChannel(
        channelOf(replan(lineup, catalog), "alpha"),
      );
      expect(rulesFor(starter, boundary).sources).toEqual(studios);
      expect(rulesFor(starter, boundary).formatVersion).toBe(7);
    }
    const recipe = catalog.recipes[0] as Recipe;
    expect(
      RecipeResolver.resolve(recipe, SERVER, 0, NO_NAMES, NO_LIBRARY)
        .formatVersion,
    ).toBe(7);
    const beforeTheGate = RecipeResolver.resolve(
      recipe,
      SERVER,
      0,
      NO_NAMES,
      NO_LIBRARY,
      false,
    );
    expect(beforeTheGate.formatVersion).toBe(7);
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
