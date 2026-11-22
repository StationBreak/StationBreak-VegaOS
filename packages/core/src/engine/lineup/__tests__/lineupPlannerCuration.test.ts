// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import { CollectionNames, type RuleSnapshot } from "../../../model/types";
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
  DAY_MS,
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
import { collection, idOf } from "../../../testing/snapshots";
import {
  createLineup,
  createLineupChannel,
  customSource,
  starterSource,
  LineupIds,
  type Lineup,
  type LineupChannel,
  type ShelfReason,
} from "../lineup";
import { LineupDefaults } from "../lineupDefaults";
import { LineupEdits, setNumberEdit, switchOffEdit } from "../lineupEdits";
import { LineupPlanner } from "../lineupPlanner";
import { rolled, rulesFor } from "../lineupRoll";
import { KeptReasonsMemo } from "../plannerSelection";
import type { Recipe, StarterCatalogView } from "../recipe";
import { exactMatcher, type Theme } from "../theme";

// Ported from LineupPlannerCurationTest.kt: with a themed catalog the planner selects by identity, and shelves
// untouched starters at the boundary (spec 23).

const noon = 12n * 3_600_000n;
const boundary = nextDayStart(noon);

function selecting(
  recipes: readonly Recipe[],
  version = 1,
): StarterCatalogView {
  return testCatalog(recipes, { version, selectsByIdentity: true });
}

const EMPTY_THEME: Theme = {
  anchors: [],
  themeStudios: [],
  format: null,
  animeOnly: false,
};

function themed(recipe: Recipe): Recipe {
  return copyRecipe(recipe, { ordering: "curated", theme: EMPTY_THEME });
}

function genre(...names: string[]): Source[] {
  return names.map((name) => ({ kind: "genre", name, extras: NO_EXTRAS }));
}

const five: readonly (readonly [string, number])[] = [
  ["alpha", 110],
  ["bravo", 120],
  ["charlie", 210],
  ["delta", 310],
  ["echo", 410],
];

// "dup" is about the same genre as "alpha" with a higher number: every title homes on "alpha".
const baseRecipes: Recipe[] = [
  ...five.map(([k, n]) => recipeOf(k, n)),
  recipeOf("tots", 10),
  recipeOf("dup", 150, { sources: genre("alpha") }),
];
const catalog = selecting(baseRecipes.map(themed));
const unthemed = testCatalog(baseRecipes);

function fills(extra: Record<string, number> = {}): Map<string, number> {
  const out = new Map<string, number>();
  for (const k of [...five.map(([key]) => key), "tots"]) {
    out.set(k, QUALIFYING_ITEMS);
  }
  for (const [k, v] of Object.entries(extra)) out.set(k, v);
  return out;
}

function first(
  library: RuleSnapshot = libraryOf(fills()),
  c: StarterCatalogView = catalog,
): Lineup {
  const lineup = planOf(null, library, c);
  expect(lineup.finalised).toBe(true);
  return lineup;
}

function replan(
  lineup: Lineup,
  library: RuleSnapshot,
  c: StarterCatalogView = catalog,
  nowMs: bigint = noon,
  boundaryMs: bigint = boundary,
): Lineup {
  return planOf(lineup, library, c, { nowMs, boundaryMs });
}

// On the air from the boundary: switched on by the planner to start then.
function startsAtTheBoundary(channel: LineupChannel): boolean {
  return channel.state === "on" && channel.onSinceMs === boundary;
}

function firstAround(
  kept: readonly LineupChannel[],
  library: RuleSnapshot,
  c: StarterCatalogView,
): Lineup {
  const boundaryMs = nextDayStart(1_000n);
  return LineupPlanner.plan(
    null,
    SERVER,
    USER,
    0,
    library,
    NO_NAMES,
    1_000n,
    boundaryMs,
    { catalog: c, kept },
  );
}

function custom(n: number): LineupChannel {
  return createLineupChannel({
    id: channelId(`custom:${n}`),
    defaultNumber: null,
    numberOverride: 600 + n,
    nameOverride: null,
    state: "on",
    source: customSource(rules(genre("none"))),
    onSinceMs: 0n,
  });
}

function chosenShelf(
  channel: LineupChannel,
  reason: ShelfReason | null,
): LineupChannel {
  return copyChannel(channel, {
    state: "shelf",
    viewerChoice: "touched",
    shelfReason: reason,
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

// An untouched starter on the air and not leaving.
function staying(lineup: Lineup, key: string): boolean {
  const channel = channelOf(lineup, key);
  return channel.state === "on" && channel.leavesAtMs === null;
}

function stayingOf(lineup: Lineup, ...keys: string[]): string[] {
  return keys.filter((k) => staying(lineup, k));
}

function reasonOf(lineup: Lineup, key: string): ShelfReason | null {
  return channelOf(lineup, key).shelfReason;
}

function keyed(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `r${String(i).padStart(2, "0")}`);
}

describe("LineupPlanner curation", () => {
  // ADR-0026 and Task 6: a themed refresh that picks a shelved studio starter writes it at 5 (the resolver's
  // floor), whether it was stored at 4 or at 3: never lower than the 4 it said.
  it("aPickedStudioStarterThatSays4IsWrittenAt5", () => {
    const sources: Source[] = [
      ...genre("foxtrot"),
      { kind: "studio", name: "Studio A", extras: NO_EXTRAS },
    ];
    const foxtrot = recipeOf("foxtrot", 130, { sources });
    const withFoxtrot = selecting([...catalog.recipes, themed(foxtrot)]);
    for (const stored of [3, 4]) {
      const lineup = withChannel(
        first(libraryOf(fills()), withFoxtrot),
        "foxtrot",
        (c) => {
          const source = starterOf(c);
          return copyChannel(c, {
            source: starterSource({
              ...source,
              rules: { ...source.rules, formatVersion: stored },
            }),
          });
        },
      );
      expect(channelOf(lineup, "foxtrot").state).toBe("shelf");
      const next = replan(
        lineup,
        libraryOf(fills({ foxtrot: QUALIFYING_ITEMS })),
        withFoxtrot,
      );
      const picked = channelOf(next, "foxtrot");
      expect(startsAtTheBoundary(picked)).toBe(true);
      // Written at 5 (the resolver's floor), whether stored at 4 or at 3: never lower than the 4 it said.
      expect(starterOf(picked).rules.formatVersion).toBe(5);
    }
  });

  it("theFirstChoiceUsesSelection", () => {
    const library = libraryOf(fills());
    const selected = first(library);
    // "dup" fills on its own, but once every title has its best home it holds none.
    expect(channelOf(selected, "dup").state).toBe("shelf");
    expect(reasonOf(selected, "dup")).toBe("tooThin");
    const all = new Set([
      "alpha",
      "bravo",
      "charlie",
      "delta",
      "echo",
      "tots",
      "kids-odds",
      "odds",
    ]);
    expect(onKeys(selected)).toEqual(all);
    // An unthemed catalog keeps the ranking: "dup" fills, so it is on, and nothing carries a reason.
    const ranked = first(library, unthemed);
    expect(channelOf(ranked, "dup").state).toBe("on");
    expect(ranked.channels.every((c) => c.shelfReason === null)).toBe(true);
  });

  // A themed refresh switches nothing on in the middle of a day (D1, Task 21 fix round 2): the starter it picks is on
  // from the boundary (`onSinceMs`), as one it leaves out leaves at it. Today's on-set goes into the basis.
  it("anUntouchedShelvedStarterThatNowQualifiesStartsAtTheBoundary", () => {
    const withFoxtrot = selecting([
      ...catalog.recipes,
      themed(recipeOf("foxtrot", 130)),
    ]);
    const lineup = first(libraryOf(fills()), withFoxtrot);
    expect(channelOf(lineup, "foxtrot").state).toBe("shelf");
    expect(channelOf(lineup, "foxtrot").shelfReason).toBe("empty");
    const library = libraryOf(fills({ foxtrot: QUALIFYING_ITEMS }));

    const next = replan(lineup, library, withFoxtrot);

    const foxtrot = channelOf(next, "foxtrot");
    // on from the boundary, not now
    expect(startsAtTheBoundary(foxtrot)).toBe(true);
    expect(foxtrot.shelfReason).toBeNull();
    expect(foxtrot.leavesAtMs).toBeNull();
    // nothing of it aired before, so its rules apply at once
    expect(starterOf(foxtrot).previousRules).toBeNull();
    // today's on-set is kept for today
    const basis = next.curationBasis;
    expect(basis).not.toBeNull();
    expect(basis?.fromMs).toBe(boundary);
    expect(
      [...(basis?.on ?? [])].some(
        (id) => id.value === LineupIds.starter("foxtrot").value,
      ),
    ).toBe(false);
    // A later plan the same day keeps it starting at the boundary; one that no longer picks it shelves it.
    expect(
      startsAtTheBoundary(
        channelOf(replan(next, library, withFoxtrot, noon + 1_000n), "foxtrot"),
      ),
    ).toBe(true);
    const dropped = channelOf(
      replan(next, libraryOf(fills()), withFoxtrot, noon + 2_000n),
      "foxtrot",
    );
    // it never aired, so it goes back on the shelf
    expect(dropped.state).toBe("shelf");
    expect(dropped.leavesAtMs).toBeNull();
    // A viewer switch-off before it starts shelves it too.
    const off = LineupEdits.apply(
      next,
      switchOffEdit(LineupIds.starter("foxtrot")),
      noon,
      boundary,
      withFoxtrot,
    );
    expect(off.kind).toBe("applied");
    expect(channelOf((off as { lineup: Lineup }).lineup, "foxtrot").state).toBe(
      "shelf",
    );
  });

  it("anUntouchedOnStarterThatFailsLeavesAtTheNextBoundary", () => {
    const lineup = first();
    const emptied = libraryOf(fills({ delta: 0 }));

    const next = replan(lineup, emptied);

    const delta = channelOf(next, "delta");
    // "it airs until the boundary"
    expect(delta.state).toBe("on");
    expect(delta.leavesAtMs).toBe(boundary);
    expect(delta.shelfReason).toBe("empty");
    expect(channelOf(rolled(next, boundary), "delta").state).toBe("shelf");
    // A later plan keeps the boundary it was given first.
    const later = replan(
      next,
      emptied,
      catalog,
      noon + 1_000n,
      boundary + DAY_MS,
    );
    expect(channelOf(later, "delta").leavesAtMs).toBe(boundary);
    // Once it fills again it stays.
    const back = replan(next, libraryOf(fills()), catalog, noon + 2_000n);
    expect(staying(back, "delta")).toBe(true);
    expect(channelOf(back, "delta").shelfReason).toBeNull();
  });

  it("aViewerChosenStarterNeverLeaves", () => {
    const lineup = withChannel(first(), "delta", (c) =>
      copyChannel(c, { viewerChoice: "touched" }),
    );

    const next = replan(lineup, libraryOf(fills({ delta: 0 })));

    expect(staying(next, "delta")).toBe(true);
    expect(channelOf(next, "delta").shelfReason).toBeNull();
  });

  // A lineup read from a file before version 3 cannot tell the viewer's switch-ons from the planner's: before its
  // first selection the planner infers them (A7). Delta, empty now, is outside the top the ranking would pick, so it
  // reads as the viewer's and stays; a shelved one still switches on, from the boundary.
  it("anUpgradedLineupHasItsChoicesInferredBeforeItsFirstSelection", () => {
    const withFoxtrot = selecting([
      ...catalog.recipes,
      themed(recipeOf("foxtrot", 130)),
    ]);
    const lineup = createLineup({
      ...first(libraryOf(fills()), withFoxtrot),
      viewerChoicesKnown: false,
    });

    const library = libraryOf(fills({ delta: 0, foxtrot: QUALIFYING_ITEMS }));
    const next = replan(lineup, library, withFoxtrot);

    expect(next.viewerChoicesKnown).toBe(true);
    expect(channelOf(next, "delta").chosenByViewer).toBe(true);
    expect(staying(next, "delta")).toBe(true);
    expect(channelOf(next, "alpha").chosenByViewer).toBe(false);
    expect(startsAtTheBoundary(channelOf(next, "foxtrot"))).toBe(true);
  });

  it("shelvedStartersCarryTheirReason", () => {
    const late = themed(recipeOf("late", 520, { optIn: true }));
    // 44 more filling starters, numbered after "charlie" and before "delta", fill the planner's 48 picks with the four
    // that come first: "delta" and "echo" qualify but wait behind them.
    const fillers = Array.from({ length: 44 }, (_, i) =>
      themed(recipeOf(`f${i}`, 220 + i)),
    );
    const withMore = selecting([
      ...catalog.recipes,
      themed(recipeOf("foxtrot", 130)),
      late,
      ...fillers,
    ]);
    const library = libraryOf(
      fills({
        late: QUALIFYING_ITEMS,
        ...Object.fromEntries(fillers.map((f) => [f.key, QUALIFYING_ITEMS])),
      }),
    );
    // The viewer's own channels cost the planner no seat (#785).
    const kept = Array.from({ length: 44 }, (_, i) => custom(i));

    const lineup = firstAround(kept, library, withMore);

    const starterKeys = new Set(withMore.recipes.map((r) => r.key));
    expect(
      new Set([...onKeys(lineup)].filter((k) => starterKeys.has(k))),
    ).toEqual(
      new Set([
        "tots",
        "alpha",
        "bravo",
        "charlie",
        ...fillers.map((f) => f.key),
      ]),
    );
    expect(reasonOf(lineup, "delta")).toBe("belowCap");
    expect(reasonOf(lineup, "echo")).toBe("belowCap");
    expect(reasonOf(lineup, "dup")).toBe("tooThin");
    expect(reasonOf(lineup, "foxtrot")).toBe("empty");
    expect(reasonOf(lineup, "late")).toBe("optIn");
    for (const channel of lineup.channels) {
      if (channel.state === "on") expect(channel.shelfReason).toBeNull();
      if (channel.state === "shelf") expect(channel.shelfReason).not.toBeNull();
    }
    // A refresh keeps every shelved starter's reason.
    const next = replan(lineup, library, withMore);
    expect(reasonOf(next, "late")).toBe("optIn");
    expect(reasonOf(next, "foxtrot")).toBe("empty");
    expect(reasonOf(next, "delta")).toBe("belowCap");
  });

  // The seat rule (#785): 44 own channels and a pinned starter inside the top take no seat from the planner's picks. The
  // old rule (50 - 2 leftovers - 44 - 1 pinned) left room for three and shelved delta and echo.
  it("customAndPinnedChannelsTakeNoSeatFromThePlannersPicks", () => {
    const lineup = withChannel(withCustoms(first(), 44), "alpha", (c) =>
      copyChannel(c, { viewerChoice: "touched" }),
    );

    const next = replan(lineup, libraryOf(fills()));

    expect(staying(next, "alpha")).toBe(true);
    const stay = ["tots", "bravo", "charlie", "delta", "echo"].filter((k) =>
      staying(next, k),
    );
    expect(stay).toEqual(["tots", "bravo", "charlie", "delta", "echo"]);
    expect(
      next.channels.every((c) => c.shelfReason === null || c.state === "shelf"),
    ).toBe(true);
    // And none is leaving.
    expect(next.channels.filter((c) => c.leavesAtMs !== null)).toEqual([]);
  });

  it("aPinnedOptInStarterIsACandidate", () => {
    const late = themed(recipeOf("late", 520, { optIn: true }));
    const latest = themed(recipeOf("latest", 530, { sources: genre("late") }));
    const withLate = selecting([...catalog.recipes, late, latest]);
    const library = libraryOf(fills({ late: QUALIFYING_ITEMS }));
    const lineup = first(library, withLate);
    expect(reasonOf(lineup, "late")).toBe("optIn");
    expect(staying(lineup, "latest")).toBe(true);

    // The viewer switches the opt-in starter on: it takes its titles' homes, so "latest" holds none.
    const chosen = withChannel(lineup, "late", (c) =>
      copyChannel(c, {
        state: "on",
        viewerChoice: "touched",
        shelfReason: null,
      }),
    );
    const next = replan(chosen, library, withLate);

    expect(staying(next, "late")).toBe(true);
    expect(channelOf(next, "late").shelfReason).toBeNull();
    expect(channelOf(next, "latest").leavesAtMs).toBe(boundary);
    expect(reasonOf(next, "latest")).toBe("tooThin");
  });

  // The seat rule (#785): the room is the planner's picks whatever else is on or leaving, so with 45 own channels, "alpha"
  // leaving (and now empty) and delta and echo waiting on the shelf, both waiting ones start at the boundary. The old rule
  // left room for three: delta and echo stayed on the shelf as BelowCap.
  it("aLeavingChannelAndOwnChannelsLeaveThePlannersRoomWhole", () => {
    let lineup = withCustoms(first(), 45);
    lineup = withChannel(lineup, "alpha", (c) =>
      copyChannel(c, { leavesAtMs: boundary, shelfReason: "empty" }),
    );
    lineup = withChannel(lineup, "delta", (c) =>
      copyChannel(c, { state: "shelf" }),
    );
    lineup = withChannel(lineup, "echo", (c) =>
      copyChannel(c, { state: "shelf" }),
    );

    const next = replan(lineup, libraryOf(fills({ alpha: 0 })));

    expect(
      stayingOf(next, "tots", "bravo", "charlie", "delta", "echo"),
    ).toEqual(["tots", "bravo", "charlie", "delta", "echo"]);
    expect(channelOf(next, "alpha").leavesAtMs).toBe(boundary);
    expect(startsAtTheBoundary(channelOf(next, "delta"))).toBe(true);
    expect(startsAtTheBoundary(channelOf(next, "echo"))).toBe(true);
  });

  it("thePlannerSetsTheBasisWhenTheOnSetChanges", () => {
    const lineup = first();
    const before = new Set(
      lineup.channels
        .filter((c) => c.state === "on" && c.source.kind === "starter")
        .map((c) => c.id),
    );
    // "nothing changed"
    expect(replan(lineup, libraryOf(fills())).curationBasis).toBeNull();

    const next = replan(lineup, libraryOf(fills({ delta: 0 })));

    expect(next.curationBasis).toEqual({
      fromMs: boundary,
      on: before,
      household: true,
    });
  });

  it("thePreviousRulesStayWithinTheKeeperBound", () => {
    // 70 starters, every one switched on by the viewer: more than the keeper bound (60) are on. The bound was the cap (50)
    // before the seat rule gave the keepers their own.
    const keys = keyed(70);
    const v1 = selecting(keys.map((k, i) => themed(recipeOf(k, 200 + i))));
    const library = libraryOf(
      new Map(keys.map((k) => [k, QUALIFYING_ITEMS] as const)),
    );
    const chosen = first(library, v1);
    const lineup = createLineup({
      ...chosen,
      channels: chosen.channels.map((c) =>
        c.source.kind === "starter"
          ? copyChannel(c, { state: "on", viewerChoice: "touched" })
          : c,
      ),
    });

    function version(n: number): StarterCatalogView {
      return selecting(
        keys.map((k, i) =>
          themed(recipeOf(k, 200 + i, { sources: genre(k, `v${n}`) })),
        ),
        n,
      );
    }
    const next = replan(lineup, library, version(2));
    const again = replan(next, library, version(3), noon + 1_000n);

    for (const [n, planned] of [
      [2, next],
      [3, again],
    ] as const) {
      const on = planned.channels.filter(
        (c) => c.state === "on" && c.source.kind === "starter",
      );
      expect(on.length).toBe(70);
      const copies = planned.channels.filter(
        (c) => c.source.kind === "starter" && c.source.previousRules !== null,
      ).length;
      // `${copies} previous copies`
      expect(copies <= LineupDefaults.KEEPER_COPIES).toBe(true);
      // The keepers keep today's rules; a starter beyond the keeper bound holds no copy and takes the new rules at once
      // (the documented edge of more than the bound on).
      for (const key of keys.slice(0, 10)) {
        expect(starterOf(channelOf(lineup, key)).rules).toEqual(
          rulesFor(starterOf(channelOf(planned, key)), noon),
        );
      }
      for (const key of keys.slice(-10)) {
        expect(
          rulesFor(starterOf(channelOf(planned, key)), noon).sources,
        ).toContainEqual({ kind: "genre", name: `v${n}`, extras: NO_EXTRAS });
        expect(starterOf(channelOf(planned, key)).previousRules).toBeNull();
      }
    }
    const later = rolled(again, boundary);
    expect(
      starterOf(channelOf(later, keys[keys.length - 1] as string)).rules
        .sources,
    ).toContainEqual({ kind: "genre", name: "v3", extras: NO_EXTRAS });
  });
});

// A recipe that fills only through a household collection ("Box Set 2", not a server's "... Collection").
const boxSet = idOf(0xb2);
const boxNames = new CollectionNames(new Map([[boxSet, "Box Set 2"]]));
const house = copyRecipe(recipeOf("house", 130), {
  ordering: "curated",
  theme: {
    anchors: [{ kind: "collection", match: exactMatcher("Box Set 2") }],
    themeStudios: [],
    format: null,
    animeOnly: false,
  },
});
const withHouse = selecting([...catalog.recipes, house]);

function householdLibrary(): RuleSnapshot {
  const library = libraryOf(fills({ members: QUALIFYING_ITEMS }));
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

function householdPlan(lineup: Lineup): Lineup {
  return planOf(lineup, householdLibrary(), withHouse, {
    nowMs: noon,
    names: boxNames,
    boundaryMs: boundary,
  });
}

function fromNothing(flag: boolean): Lineup {
  return LineupPlanner.plan(
    null,
    SERVER,
    USER,
    0,
    householdLibrary(),
    boxNames,
    1_000n,
    nextDayStart(1_000n),
    { catalog: withHouse, useMyCollections: flag },
  );
}

describe("LineupPlanner curation, household and reasons", () => {
  it("householdOffChangesWhatThePlannerSelects", () => {
    expect(channelOf(fromNothing(true), "house").state).toBe("on");
    const off = channelOf(fromNothing(false), "house");
    expect(off.state).toBe("shelf");
    // "with the household's collections off nothing fits it"
    expect(off.shelfReason).toBe("empty");

    // Switched off earlier today: it airs today and leaves at the boundary.
    const on = fromNothing(true);
    const switchedOff = createLineup({
      ...on,
      useMyCollections: false,
      curationBasis: { fromMs: boundary, on: new Set(), household: true },
    });
    const leaving = householdPlan(switchedOff);
    expect(channelOf(leaving, "house").leavesAtMs).toBe(boundary);
    expect(reasonOf(leaving, "house")).toBe("empty");
  });

  // A shelved starter the selection picks starts at the boundary, so only the boundary's flag counts.
  it("aShelvedStarterStartsAtTheBoundaryUnderTheBoundarysFlag", () => {
    const shelved = withChannel(fromNothing(true), "house", (c) =>
      copyChannel(c, { state: "shelf" }),
    );

    function refreshed(flag: boolean, basis: boolean | null): LineupChannel {
      const held =
        basis === null
          ? null
          : { fromMs: boundary, on: new Set<never>(), household: basis };
      return channelOf(
        householdPlan(
          createLineup({
            ...shelved,
            useMyCollections: flag,
            curationBasis: held,
          }),
        ),
        "house",
      );
    }
    expect(startsAtTheBoundary(refreshed(true, null))).toBe(true);
    // Off from tomorrow.
    expect(refreshed(false, true).state).toBe("shelf");
    // On from tomorrow, though off today: it starts at the boundary, when the flag is on.
    expect(startsAtTheBoundary(refreshed(true, false))).toBe(true);
  });

  // A viewer's renumber of a starter that is leaving keeps it: the edit clears the leaving time, and the planner pins a
  // chosen starter on the air even if a leaving time is still set.
  it("aRenumberedLeavingStarterStays", () => {
    const emptied = libraryOf(fills({ delta: 0 }));
    const leaving = replan(first(), emptied);
    expect(channelOf(leaving, "delta").leavesAtMs).toBe(boundary);

    const edit = setNumberEdit(LineupIds.starter("delta"), 311);
    const outcome = LineupEdits.apply(leaving, edit, noon, boundary, catalog);
    expect(outcome.kind).toBe("applied");
    const renumbered = (outcome as { lineup: Lineup }).lineup;
    expect(channelOf(renumbered, "delta").leavesAtMs).toBeNull();
    expect(channelOf(renumbered, "delta").shelfReason).toBeNull();
    const next = replan(renumbered, emptied, catalog, noon + 1_000n);
    expect(staying(next, "delta")).toBe(true);
    expect(channelOf(next, "delta").shelfReason).toBeNull();

    // Chosen but still marked as leaving (written before the edit cleared it): the planner clears it.
    const stale = withChannel(leaving, "delta", (c) =>
      copyChannel(c, { viewerChoice: "touched" }),
    );
    const pinned = channelOf(
      replan(stale, emptied, catalog, noon + 1_000n),
      "delta",
    );
    expect(pinned.state).toBe("on");
    expect(pinned.leavesAtMs).toBeNull();
    expect(pinned.shelfReason).toBeNull();
  });

  it("everyShelvedStarterHasACurrentReason", () => {
    const late = themed(recipeOf("late", 520, { optIn: true }));
    const golf = themed(recipeOf("golf", 140));
    const more = selecting([
      ...catalog.recipes,
      themed(recipeOf("foxtrot", 130)),
      golf,
      late,
    ]);
    const library = libraryOf(
      fills({ late: QUALIFYING_ITEMS, golf: QUALIFYING_ITEMS }),
    );
    let lineup = first(library, more);
    // The viewer gave alpha golf's number, so golf waits on the shelf with none.
    lineup = withChannel(lineup, "golf", (c) =>
      copyChannel(c, {
        state: "shelf",
        defaultNumber: null,
        shelfReason: null,
      }),
    );
    lineup = withChannel(lineup, "alpha", (c) =>
      copyChannel(c, { numberOverride: 140, viewerChoice: "touched" }),
    );
    // Shelved by the viewer's choice, each with a stale reason or none.
    lineup = withChannel(lineup, "echo", (c) => chosenShelf(c, "empty"));
    lineup = withChannel(lineup, "dup", (c) =>
      copyChannel(c, { viewerChoice: "touched", shelfReason: null }),
    );
    lineup = withChannel(lineup, "foxtrot", (c) =>
      copyChannel(c, { viewerChoice: "touched", shelfReason: "belowCap" }),
    );

    const next = replan(lineup, library, more);

    const shelved = next.channels.filter(
      (c) => c.state === "shelf" && c.source.kind === "starter",
    );
    for (const channel of shelved) expect(channel.shelfReason).not.toBeNull();
    // "no number, so no room to air"
    expect(reasonOf(next, "golf")).toBe("belowCap");
    // "it would qualify"
    expect(reasonOf(next, "echo")).toBe("belowCap");
    expect(reasonOf(next, "dup")).toBe("tooThin");
    expect(reasonOf(next, "foxtrot")).toBe("empty");
    expect(reasonOf(next, "late")).toBe("optIn");
    // "the viewer's shelf choice holds"
    expect(channelOf(next, "echo").state).toBe("shelf");
  });

  // PR 5 final round, item 3: an opt-in starter the viewer touched (switched off, or renumbered) and that waits on the
  // shelf is still off for being opt-in: it shows that reason, never one from the homing (it would qualify here).
  it("aShelvedOptInStarterTheViewerTouchedShowsOptIn", () => {
    const late = themed(recipeOf("late", 520, { optIn: true }));
    const withLate = selecting([...catalog.recipes, late]);
    const library = libraryOf(fills({ late: QUALIFYING_ITEMS }));
    const lineup = first(library, withLate);
    const touched = withChannel(lineup, "late", (c) => chosenShelf(c, null));
    const renumbered = withChannel(lineup, "late", (c) =>
      copyChannel(c, { numberOverride: 525, viewerChoice: "touched" }),
    );

    expect(reasonOf(replan(touched, library, withLate), "late")).toBe("optIn");
    expect(reasonOf(replan(renumbered, library, withLate), "late")).toBe(
      "optIn",
    );
  });

  // PR 5 final round, item 8: the kept starters' reasons are worked out by a homing; with a memo and the snapshot's
  // generation, a plan whose inputs to them are those of the plan before reuses its reasons and skips the homing.
  it("theKeptReasonsAreReusedWhileNothingTheyReadChanges", () => {
    const library = libraryOf(fills());
    let lineup = first(library);
    lineup = withChannel(lineup, "echo", (c) => chosenShelf(c, "empty"));
    lineup = withChannel(lineup, "dup", (c) => chosenShelf(c, null));
    const memo = new KeptReasonsMemo();

    function plan(
      current: Lineup,
      generation: bigint | null,
      m: KeptReasonsMemo | null = memo,
      snap: RuleSnapshot = library,
    ): Lineup {
      return LineupPlanner.plan(
        current,
        SERVER,
        USER,
        0,
        snap,
        NO_NAMES,
        noon,
        boundary,
        {
          catalog,
          snapshotGeneration: generation,
          keptReasons: m,
        },
      );
    }

    const once = plan(lineup, 1n);
    expect(memo.homings).toBe(1);
    const twice = plan(once, 1n);
    // "nothing they read changed: no homing"
    expect(memo.homings).toBe(1);
    expect(twice).toEqual(once);
    // The same reasons as a plan with no memo.
    expect(plan(lineup, null, null)).toEqual(once);
    expect(reasonOf(once, "echo")).toBe("belowCap");
    expect(reasonOf(once, "dup")).toBe("tooThin");

    // A new generation (the library changed) homes again, and so does a change of a kept starter.
    const grown = libraryOf(fills({ dup: QUALIFYING_ITEMS }));
    const again = plan(twice, 2n, memo, grown);
    expect(memo.homings).toBe(2);
    expect(plan(twice, null, null, grown)).toEqual(again);
    plan(
      withChannel(again, "bravo", (c) => chosenShelf(c, null)),
      2n,
      memo,
      grown,
    );
    // "another kept starter"
    expect(memo.homings).toBe(3);

    // Other libraries with the same generation (another choice of libraries) home again too.
    plan(again, 2n, memo, grown);
    // "back to the lineup before"
    expect(memo.homings).toBe(4);
    const otherLibraries: RuleSnapshot = {
      ...grown,
      libraries: new Set([...grown.libraries, idOf(0x7777)]),
    };
    plan(again, 2n, memo, otherLibraries);
    // "the libraries are part of the inputs"
    expect(memo.homings).toBe(5);
    plan(again, 2n, memo, otherLibraries);
    expect(memo.homings).toBe(5);

    // No kept starter: no homing at all.
    const none = new KeptReasonsMemo();
    plan(first(library), 1n, none);
    expect(none.homings).toBe(0);
  });

  // While a newer catalog waits for a collection pass over a lineup already selected, nothing switches on or off.
  it("aWaitingCatalogHoldsTheOnSet", () => {
    const v3 = selecting(catalog.recipes, 3);
    const v4 = selecting(
      [...catalog.recipes, themed(recipeOf("foxtrot", 130))],
      4,
    );
    const lineup = withChannel(first(libraryOf(fills()), v3), "delta", (c) =>
      copyChannel(c, { state: "shelf" }),
    );
    // An incremental sync: charlie is now empty, delta fills.
    const incremental = libraryOf(fills({ charlie: 0 }), {
      collectionsSynced: false,
    });

    const held = replan(lineup, incremental, v4);

    expect(onKeys(held)).toEqual(onKeys(lineup));
    expect(held.channels.every((c) => c.leavesAtMs === null)).toBe(true);
    expect(held.catalogVersion).toBe(3);
    // On its own catalog the same refresh selects: charlie leaves at the boundary, delta comes on then.
    const selected = replan(lineup, incremental, v3);
    expect(channelOf(selected, "charlie").leavesAtMs).toBe(boundary);
    expect(startsAtTheBoundary(channelOf(selected, "delta"))).toBe(true);
  });

  // The seat rule (#785): a custom channel costs the planner no seat, however many there are. The old rule left no room for
  // any starter once the customs filled the cap, and shelved every untouched one at the boundary.
  it("noNumberOfCustomChannelsShelvesAnUntouchedStarterAtTheBoundary", () => {
    for (const customs of [LineupDefaults.CAP - 2, LineupDefaults.CAP + 5]) {
      const next = replan(withCustoms(first(), customs), libraryOf(fills()));
      for (const key of [
        "tots",
        "alpha",
        "bravo",
        "charlie",
        "delta",
        "echo",
      ]) {
        // `${customs}: ${key}`
        expect(channelOf(next, key).leavesAtMs).toBeNull();
        expect(reasonOf(next, key)).toBeNull();
        expect(staying(next, key)).toBe(true);
      }
    }
  });

  it("withEveryStarterOnPinnedNothingLeaves", () => {
    const base = first();
    const lineup = createLineup({
      ...base,
      channels: base.channels.map((c) =>
        c.source.kind === "starter" && c.state === "on"
          ? copyChannel(c, { viewerChoice: "touched" })
          : c,
      ),
    });

    const next = replan(lineup, libraryOf(fills({ delta: 0, tots: 0 })));

    expect(next.channels.every((c) => c.leavesAtMs === null)).toBe(true);
    expect(onKeys(next)).toEqual(onKeys(lineup));
    // "a pinned kid starter stays too"
    expect(staying(next, "tots")).toBe(true);
  });

  it("anUntouchedKidStarterThatEmptiesLeaves", () => {
    const next = replan(first(), libraryOf(fills({ tots: 0 })));
    expect(channelOf(next, "tots").leavesAtMs).toBe(boundary);
    expect(reasonOf(next, "tots")).toBe("empty");
  });

  it("aQuietRefreshChangesNothing", () => {
    const library = libraryOf(fills());
    const lineup = first(library);
    const once = replan(lineup, library);
    const twice = replan(once, library, catalog, noon + 1_000n);
    expect(once).toEqual(lineup);
    expect(twice).toEqual(once);
  });
});
