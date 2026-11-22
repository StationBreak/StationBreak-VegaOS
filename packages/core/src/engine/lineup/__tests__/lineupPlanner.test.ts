// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  CollectionNames,
  type RuleItem,
  type RuleSnapshot,
} from "../../../model/types";
import type { ChannelRules } from "../../../rules/types";
import {
  NO_LIBRARY,
  NO_NAMES,
  SERVER,
  TEST_LEFTOVERS,
  USER,
  copyRecipe,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import { sourceCollection } from "../../../testing/curationFixtures";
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
import { collection, idOf } from "../../../testing/snapshots";
import { NO_EXTRAS, type Source } from "../../../rules/types";
import {
  channelNumber,
  createLineup,
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  starterSource,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupDefaults } from "../lineupDefaults";
import { LineupPlanner } from "../lineupPlanner";
import { Planning } from "../planning";
import {
  createLeftoversRecipe,
  createRecipe,
  type Recipe,
  type StarterCatalogView,
} from "../recipe";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";

// Ported from LineupPlannerTest.kt: the planner's first choice and its refreshes under a ranking catalog.

// Five grown-up recipes and one kids recipe, all filling: enough to finalise.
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

function fills(
  extra: Record<string, number> = {},
  catalog: StarterCatalogView = base,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of catalog.recipes) out.set(r.key, QUALIFYING_ITEMS);
  for (const [k, v] of Object.entries(extra)) out.set(k, v);
  return out;
}

function firstLineup(
  catalog: StarterCatalogView = base,
  extra: Record<string, number> = {},
  offset = 0,
): Lineup {
  const lineup = planOf(null, libraryOf(fills(extra, catalog)), catalog, {
    offset,
  });
  expect(lineup.finalised).toBe(true);
  return lineup;
}

function keyed(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `r${String(i).padStart(2, "0")}`);
}

const fiveKeys = five.map(([k]) => k);

function unset(channel: LineupChannel): LineupChannel {
  const s = starterOf(channel);
  return copyChannel(channel, {
    source: starterSource({
      ...s,
      rules: {
        ...s.rules,
        timing: { ...s.rules.timing, alignToGrid: null },
      },
    }),
  });
}

function rulesSeed(channel: LineupChannel, seed: bigint): LineupChannel {
  const s = starterOf(channel);
  return copyChannel(channel, {
    source: starterSource({ ...s, rules: { ...s.rules, seed } }),
  });
}

function stateOf(lineup: Lineup, key: string): string {
  return channelOf(lineup, key).state;
}

describe("LineupPlanner", () => {
  it("firstSetupTurnsOnBestFillingUnderCap", () => {
    // 60 qualifying recipes in the Drama and Genre bands; r12 ties with r11 at the cut, and r11 wins by key.
    const keys = keyed(60);
    const catalog = testCatalog(keys.map((k, i) => recipeOf(k, 200 + i)));
    const fill = new Map(
      keys.map((k, i) => [k, QUALIFYING_ITEMS + (i === 12 ? 11 : i)] as const),
    );
    const lineup = planOf(null, libraryOf(fill), catalog, { nowMs: 77n });

    expect(lineup.finalised).toBe(true);
    const on = lineup.channels.filter((c) => c.state === "on");
    expect(on.length).toBe(LineupDefaults.CAP);
    const expectedOn = new Set([...keys.slice(13), "r11", "kids-odds", "odds"]);
    expect(onKeys(lineup)).toEqual(expectedOn);
    expect(stateOf(lineup, "r12")).toBe("shelf");
    expect(stateOf(lineup, "r00")).toBe("shelf");
    // Every recipe is on the lineup at its default number; the list is in number order.
    expect(lineup.channels.length).toBe(62);
    for (const r of catalog.recipes) {
      expect(channelOf(lineup, r.key).defaultNumber).toBe(r.number);
    }
    const numbers = lineup.channels.map((c) => channelNumber(c) as number);
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    expect(
      lineup.channels.every(
        (c) =>
          c.onSinceMs === 77n &&
          c.numberOverride === null &&
          c.nameOverride === null,
      ),
    ).toBe(true);
    expect(lineup.catalogVersion).toBe(1);
    expect(lineup.utcOffsetMinutes).toBe(0);
    expect(lineup.serverId).toBe(SERVER);
    expect(lineup.userId).toBe(USER);
    const r30 = starterOf(channelOf(lineup, "r30"));
    expect(r30.edited).toBe(false);
    expect(r30.rules).toEqual(
      RecipeResolver.resolve(
        catalog.recipes[30] as Recipe,
        SERVER,
        0,
        NO_NAMES,
        NO_LIBRARY,
      ),
    );
  });

  it("aKidsRecipeThatFillsOnlyWithGrownUpItemsIsNotSwitchedOnNorCounted", () => {
    // Four grown-up recipes and "tots": the fifth qualifier is needed to finalise.
    const four = testCatalog([
      ...five.slice(0, 4).map(([k, n]) => recipeOf(k, n)),
      recipeOf("tots", 10),
    ]);
    const grownUpOnly = libraryOf(fills({}, four), { alsoKids: new Set() });
    const unfinalised = planOf(null, grownUpOnly, four);
    // "tots fills only with grown-up items, so it does not count"
    expect(unfinalised.finalised).toBe(false);

    const kidsItems = libraryOf(fills({}, four));
    // "with kids' items it counts"
    expect(planOf(null, kidsItems, four).finalised).toBe(true);

    // A finalised lineup with "tots" on the shelf does not switch it on from grown-up items either.
    const shelved = withChannel(firstLineup(), "tots", (c) =>
      copyChannel(c, { state: "shelf" }),
    );
    const lonely = libraryOf(fills(), { alsoKids: new Set() });
    expect(stateOf(planOf(shelved, lonely, base), "tots")).toBe("shelf");
    expect(stateOf(planOf(shelved, libraryOf(fills()), base), "tots")).toBe(
      "on",
    );
  });

  it("aNewStarterIsWrittenBackToBack", () => {
    const rules = firstLineup()
      .channels.filter((c) => c.source.kind === "starter")
      .map((c) => starterOf(c).rules);
    expect(
      rules.length > 0 && rules.every((r) => r.timing.alignToGrid === false),
    ).toBe(true);
  });

  it("anUneditedStarterStoredWithoutAlignToGridBecomesBackToBack", () => {
    let old = firstLineup();
    old = withChannel(old, "alpha", unset);
    old = withChannel(old, "bravo", (c) => {
      const u = unset(c);
      return copyChannel(u, {
        source: starterSource({ ...starterOf(u), edited: true }),
      });
    });
    old = withChannel(old, "charlie", (c) =>
      copyChannel(c, { source: customSource(starterOf(unset(c)).rules) }),
    );
    old = withChannel(old, "echo", (c) =>
      copyChannel(unset(c), { state: "userHidden" }),
    );
    // A call without a full collection pass re-resolves nothing, so only the migration can change these.
    const unsynced = libraryOf(fills(), { collectionsSynced: false });
    const next = planOf(old, unsynced, base, { nowMs: 2_000n });
    const alpha = starterOf(channelOf(old, "alpha")).rules;
    expect(starterOf(channelOf(next, "alpha")).rules).toEqual({
      ...alpha,
      timing: { ...alpha.timing, alignToGrid: false },
    });
    // "a hidden starter too"
    expect(starterOf(channelOf(next, "echo")).rules.timing.alignToGrid).toBe(
      false,
    );
    // "an edited channel is never touched"
    expect(
      starterOf(channelOf(next, "bravo")).rules.timing.alignToGrid,
    ).toBeNull();
    // "a custom channel is never touched"
    expect(channelOf(next, "charlie")).toEqual(channelOf(old, "charlie"));
    // "once migrated it stays put"
    expect(planOf(next, unsynced, base, { nowMs: 3_000n })).toEqual(next);
  });

  it("fewQualifiersLeaveLineupUnfinalised", () => {
    const short = fills({ echo: QUALIFYING_ITEMS - 1, tots: 0 });
    const lineup = planOf(null, libraryOf(short), base, { offset: -300 });
    expect(lineup.finalised).toBe(false);
    expect(lineup.channels.every((c) => c.state !== "on")).toBe(true);
    expect(lineup.utcOffsetMinutes).toBe(-300);

    // The next sync brings the fifth qualifier: now it finalises, at the standard offset of that call.
    const next = planOf(lineup, libraryOf(fills()), base, { offset: -240 });
    expect(next.finalised).toBe(true);
    expect(next.utcOffsetMinutes).toBe(-240);
    expect(onKeys(next)).toEqual(
      new Set([...fiveKeys, "tots", "kids-odds", "odds"]),
    );
  });

  it("firstChoiceWaitsForTheCollectionPass", () => {
    const waiting = planOf(
      null,
      libraryOf(fills(), { collectionsSynced: false }),
      base,
      { offset: -300 },
    );
    // "no first choice before the collection pass"
    expect(waiting.finalised).toBe(false);
    expect(waiting.channels.length).toBe(0);
    expect(waiting.utcOffsetMinutes).toBe(-300);

    const synced = planOf(
      waiting,
      libraryOf(fills(), { collectionsSynced: true }),
      base,
      { offset: -240 },
    );
    expect(synced.finalised).toBe(true);
    expect(synced.utcOffsetMinutes).toBe(-240);
    expect(onKeys(synced)).toEqual(
      new Set([...fiveKeys, "tots", "kids-odds", "odds"]),
    );
  });

  it("theFirstChoiceCanBeToldNotToWaitForTheCollectionPass", () => {
    const unsynced = libraryOf(fills(), { collectionsSynced: false });
    const plain = LineupPlanner.plan(
      null,
      SERVER,
      USER,
      0,
      unsynced,
      NO_NAMES,
      1_000n,
      nextDayStart(1_000n),
      { catalog: base },
    );
    // "the default still waits"
    expect(plain.finalised).toBe(false);

    const told = LineupPlanner.plan(
      null,
      SERVER,
      USER,
      0,
      unsynced,
      NO_NAMES,
      1_000n,
      nextDayStart(1_000n),
      { catalog: base, withoutCollections: true },
    );
    expect(told.finalised).toBe(true);
    expect(onKeys(told)).toEqual(
      new Set([...fiveKeys, "tots", "kids-odds", "odds"]),
    );
  });

  it("aRecipeThatFillsOnlyThroughItsCollectionIsOnAtFirstChoice", () => {
    // 60 recipes fill on their own, so the lineup is at the cap; "kaiju" fills only through its collection.
    const keys = keyed(60);
    const kaiju = recipeOf("kaiju", 320, { hints: ["Kaiju"] });
    const catalog = testCatalog([
      ...keys.map((k, i) => recipeOf(k, 200 + i)),
      kaiju,
    ]);
    const fill = new Map<string, number>([
      ...keys.map((k) => [k, QUALIFYING_ITEMS] as const),
      ["kaiju", 0],
      ["monsters", 4 * QUALIFYING_ITEMS],
    ]);
    const library = libraryOf(fill, { collectionsSynced: true });
    const members = new Set(
      library.items
        .filter((it) => it.genres.length === 1 && it.genres[0] === "monsters")
        .map((it) => it.item.id),
    );
    const kaijuId = idOf(0xc1);
    const withCollection: RuleSnapshot = {
      ...library,
      collections: new Map([
        [kaijuId, collection(kaijuId, { movies: members })],
      ]),
    };

    const without = planOf(null, library, catalog);
    // "shelved without its collection"
    expect(stateOf(without, "kaiju")).toBe("shelf");

    const names = new CollectionNames(new Map([[kaijuId, "Kaiju"]]));
    const lineup = planOf(null, withCollection, catalog, { names });
    expect(lineup.channels.filter((c) => c.state === "on").length).toBe(
      LineupDefaults.CAP,
    );
    // "ranked first by its fill"
    expect(stateOf(lineup, "kaiju")).toBe("on");
    expect(starterOf(channelOf(lineup, "kaiju")).rules.sources).toEqual([
      ...kaiju.sources,
      sourceCollection(kaijuId),
    ]);
  });
});

const kaiju = recipeOf("kaiju", 320, { hints: ["Kaiju"] });
const mecha = recipeOf("mecha", 330, { hints: ["Mecha"] });
const hinted = testCatalog([...base.recipes, kaiju, mecha]);
const kaijuId = idOf(0xc1);
const mechaId = idOf(0xc2);

// Kaiju fills and is switched on; mecha does not fill and waits on the shelf.
function hintedLibrary(synced = true): RuleSnapshot {
  const fill = fills({ mecha: 0 }, hinted);
  return libraryOf(fill, { collectionsSynced: synced });
}

describe("LineupPlanner hints, leftovers and catalog updates", () => {
  it("aCollectionAppearingLaterReachesUneditedStarters", () => {
    const first = planOf(null, hintedLibrary(), hinted);
    expect(starterOf(channelOf(first, "kaiju")).rules.sources).toEqual(
      kaiju.sources,
    );
    expect(stateOf(first, "mecha")).toBe("shelf");
    const seeded = withChannel(first, "kaiju", (c) => rulesSeed(c, 42n));

    // The collections appear on a later synced call, with no catalog change.
    const names = new CollectionNames(
      new Map([
        [kaijuId, "kaiju"],
        [mechaId, "MECHA"],
      ]),
    );
    const next = planOf(seeded, hintedLibrary(), hinted, {
      nowMs: 2_000n,
      names,
    });
    const rules = starterOf(channelOf(next, "kaiju")).rules;
    expect(rules.sources).toEqual([
      ...kaiju.sources,
      sourceCollection(kaijuId),
    ]);
    // "the seed is kept"
    expect(rules.seed).toBe(42n);
    // "the timing is kept"
    expect(rules.timing).toEqual(
      starterOf(channelOf(first, "kaiju")).rules.timing,
    );
    expect(channelOf(next, "kaiju").onSinceMs).toBe(
      channelOf(first, "kaiju").onSinceMs,
    );
    const shelved = channelOf(next, "mecha");
    expect(shelved.state).toBe("shelf");
    // "a shelved starter too"
    expect(starterOf(shelved).rules.sources).toEqual([
      ...mecha.sources,
      sourceCollection(mechaId),
    ]);
    // The same names again give the same rules, so nothing changes.
    expect(
      planOf(next, hintedLibrary(), hinted, { nowMs: 3_000n, names }),
    ).toEqual(next);
  });

  it("anEditedStarterKeepsItsRulesWhenCollectionsAppear", () => {
    const first = planOf(null, hintedLibrary(), hinted);
    const editedRules: ChannelRules = {
      ...starterOf(channelOf(first, "kaiju")).rules,
      name: "Mine",
    };
    const edited = withChannel(first, "kaiju", (c) =>
      copyChannel(c, {
        source: starterSource({
          recipeKey: "kaiju",
          edited: true,
          rules: editedRules,
        }),
      }),
    );
    const names = new CollectionNames(new Map([[kaijuId, "Kaiju"]]));
    expect(
      planOf(edited, hintedLibrary(), hinted, { nowMs: 2_000n, names }),
    ).toEqual(edited);
  });

  it("anUnsyncedCallChangesNoRules", () => {
    const first = planOf(null, hintedLibrary(), hinted);
    expect(first.finalised).toBe(true);
    const names = new CollectionNames(
      new Map([
        [kaijuId, "Kaiju"],
        [mechaId, "Mecha"],
      ]),
    );
    expect(
      planOf(first, hintedLibrary(false), hinted, { nowMs: 2_000n, names }),
    ).toEqual(first);

    // Once synced the hints resolve; a later unsynced call that is missing the collections keeps them.
    const synced = planOf(first, hintedLibrary(), hinted, {
      nowMs: 3_000n,
      names,
    });
    expect(starterOf(channelOf(synced, "kaiju")).rules.sources).toEqual([
      ...kaiju.sources,
      sourceCollection(kaijuId),
    ]);
    expect(
      planOf(synced, hintedLibrary(false), hinted, { nowMs: 4_000n }),
    ).toEqual(synced);
  });

  it("leftoversAlwaysOnAt33And199", () => {
    const lineup = firstLineup();
    const kids = channelOf(lineup, "kids-odds");
    expect(kids.id).toEqual(LineupIds.leftovers("kids-odds"));
    expect(channelNumber(kids)).toBe(33);
    expect(kids.state).toBe("on");
    expect(kids.source).toEqual(
      leftoversSource({ recipeKey: "kids-odds", maxRating: "PG" }),
    );
    const grown = channelOf(lineup, "odds");
    expect(grown.id).toEqual(LineupIds.leftovers("odds"));
    expect(channelNumber(grown)).toBe(199);
    expect(grown.state).toBe("on");
    expect(grown.source).toEqual(
      leftoversSource({ recipeKey: "odds", maxRating: null }),
    );
    // They stay on when the library empties.
    const empty = planOf(lineup, libraryOf(new Map()), base);
    expect(stateOf(empty, "odds")).toBe("on");
    expect(stateOf(empty, "kids-odds")).toBe("on");
  });

  it("aLeftoversCeilingComesFromTheCatalogOnEveryCall", () => {
    const catalog = testCatalog(base.recipes, {
      leftovers: StarterCatalog.leftovers,
    });
    const stored = withChannel(
      firstLineup(catalog),
      "kids-odds-and-ends",
      (c) =>
        copyChannel(c, {
          source: leftoversSource({
            recipeKey: "kids-odds-and-ends",
            maxRating: null,
          }),
        }),
    );
    // The same catalog version, synced or not: the ceiling is the catalog's.
    for (const synced of [true, false]) {
      const next = planOf(
        stored,
        libraryOf(fills(), { collectionsSynced: synced }),
        catalog,
        { nowMs: 2_000n },
      );
      expect(channelOf(next, "kids-odds-and-ends").source).toEqual(
        leftoversSource({ recipeKey: "kids-odds-and-ends", maxRating: "PG" }),
      );
    }

    // A leftovers channel whose key left the catalog keeps the ceiling it has.
    const without = testCatalog(base.recipes, {
      leftovers: StarterCatalog.leftovers.filter((l) => l.number !== 33),
    });
    const kept = planOf(stored, libraryOf(fills()), without, { nowMs: 2_000n });
    expect(channelOf(kept, "kids-odds-and-ends").source).toEqual(
      leftoversSource({ recipeKey: "kids-odds-and-ends", maxRating: null }),
    );
  });

  it("optInNeverTurnsOnByItself", () => {
    const late = recipeOf("late", 510, { optIn: true });
    const catalog = testCatalog([...base.recipes, late]);
    // Four ordinary qualifiers and a full opt-in recipe: the opt-in does not count towards finalising.
    const four = fills({ echo: 0, tots: 0, late: 500 }, catalog);
    expect(planOf(null, libraryOf(four), catalog).finalised).toBe(false);

    const lineup = planOf(
      null,
      libraryOf(fills({ late: 500 }, catalog)),
      catalog,
    );
    expect(lineup.finalised).toBe(true);
    expect(stateOf(lineup, "late")).toBe("shelf");
    const again = planOf(
      lineup,
      libraryOf(fills({ late: 900 }, catalog)),
      catalog,
    );
    expect(stateOf(again, "late")).toBe("shelf");
  });

  it("newQualifierTurnsOnAtItsNumber", () => {
    const catalog = testCatalog([...base.recipes, recipeOf("scifi", 330)]);
    const lineup = firstLineup(catalog, { scifi: QUALIFYING_ITEMS - 1 });
    expect(stateOf(lineup, "scifi")).toBe("shelf");
    expect(channelNumber(channelOf(lineup, "scifi"))).toBe(330);

    const next = planOf(lineup, libraryOf(fills({}, catalog)), catalog, {
      nowMs: 5_000n,
    });
    const scifi = channelOf(next, "scifi");
    expect(scifi.state).toBe("on");
    expect(channelNumber(scifi)).toBe(330);
    expect(scifi.onSinceMs).toBe(5_000n);
    const expected = RecipeResolver.resolve(
      catalog.recipes[catalog.recipes.length - 1] as Recipe,
      SERVER,
      0,
      NO_NAMES,
      NO_LIBRARY,
    );
    expect(starterOf(scifi).rules).toEqual(expected);
    // Nothing else moved.
    expect(next.channels.filter((c) => c.id.value !== scifi.id.value)).toEqual(
      lineup.channels.filter((c) => c.id.value !== scifi.id.value),
    );
  });

  // ADR-0026 and Task 6: a shelved studio starter is switched on at 5 (the resolver's floor), whether it was stored
  // at 4 or at 3: never lower than the 4 it said.
  it("aShelvedStudioStarterThatSays4IsSwitchedOnAt5", () => {
    const sources: Source[] = [
      { kind: "genre", name: "scifi", extras: NO_EXTRAS },
      { kind: "studio", name: "Studio A", extras: NO_EXTRAS },
    ];
    const catalog = testCatalog([
      ...base.recipes,
      recipeOf("scifi", 330, { sources }),
    ]);
    for (const stored of [3, 4]) {
      const lineup = withChannel(
        firstLineup(catalog, { scifi: QUALIFYING_ITEMS - 1 }),
        "scifi",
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
      expect(channelOf(lineup, "scifi").state).toBe("shelf");
      const scifi = channelOf(
        planOf(lineup, libraryOf(fills({}, catalog)), catalog, {
          nowMs: 5_000n,
        }),
        "scifi",
      );
      expect(scifi.state).toBe("on");
      expect(starterOf(scifi).rules.formatVersion).toBe(5);
      expect(starterOf(scifi).rules.sources).toEqual(sources);
    }
  });

  it("atCapNewQualifierWaitsOnShelf", () => {
    // The ranked rule, for a catalog that does not select by identity: it keeps the cap of 50 with the leftovers
    // counted. The seat rule (`lineupPlannerSeatRule.test.ts`) governs a selecting catalog.
    // 50 recipes: r00 falls short, the other 49 qualify and 48 of them fit beside the two leftovers channels.
    const keys = keyed(50);
    const catalog = testCatalog(keys.map((k, i) => recipeOf(k, 200 + i)));
    const fill = new Map(
      keys.map((k, i) => [k, i === 0 ? 1 : QUALIFYING_ITEMS + i] as const),
    );
    const lineup = planOf(null, libraryOf(fill), catalog);
    expect(lineup.channels.filter((c) => c.state === "on").length).toBe(
      LineupDefaults.CAP,
    );
    expect(stateOf(lineup, "r01")).toBe("shelf");

    const next = planOf(
      lineup,
      libraryOf(new Map([...fill, ["r00", 500]])),
      catalog,
      { nowMs: 9_000n },
    );
    expect(stateOf(next, "r00")).toBe("shelf");
    expect(next).toEqual(lineup);
  });

  it("userHiddenNeverReturns", () => {
    const catalog = testCatalog([...base.recipes, recipeOf("scifi", 330)]);
    let lineup = firstLineup(catalog, { scifi: 0 });
    for (const key of ["alpha", "scifi", "odds"]) {
      lineup = withChannel(lineup, key, (c) =>
        copyChannel(c, { state: "userHidden" }),
      );
    }
    const next = planOf(
      lineup,
      libraryOf(fills({ alpha: 500, scifi: 500 }, catalog)),
      catalog,
    );
    expect(stateOf(next, "alpha")).toBe("userHidden");
    expect(stateOf(next, "scifi")).toBe("userHidden");
    expect(stateOf(next, "odds")).toBe("userHidden");
  });

  it("channelThatEmptiesStaysOn", () => {
    const lineup = firstLineup();
    const next = planOf(
      lineup,
      libraryOf(fills({ alpha: 0, bravo: 0 })),
      base,
      { nowMs: 9_000n },
    );
    expect(stateOf(next, "alpha")).toBe("on");
    expect(next).toEqual(lineup);
  });

  it("channelAddedAfterClockChangeUsesLineupOffset", () => {
    const catalog = testCatalog([...base.recipes, recipeOf("scifi", 330)]);
    const lineup = firstLineup(catalog, { scifi: 0 }, -300);
    expect(lineup.utcOffsetMinutes).toBe(-300);
    // The device's standard offset is now -240; the lineup keeps the -300 it was set up with.
    const next = planOf(lineup, libraryOf(fills({}, catalog)), catalog, {
      offset: -240,
    });
    expect(next.utcOffsetMinutes).toBe(-300);
    const scifi = channelOf(next, "scifi");
    expect(scifi.state).toBe("on");
    expect(starterOf(scifi).rules.timing.broadcastDay.utcOffsetMinutes).toBe(
      -300,
    );
  });

  it("catalogUpdateRefreshesUneditedOnly", () => {
    let lineup = firstLineup();
    lineup = withChannel(lineup, "alpha", (c) => rulesSeed(c, 42n));
    lineup = withChannel(lineup, "bravo", (c) =>
      copyChannel(c, {
        source: starterSource({ ...starterOf(c), edited: true }),
      }),
    );
    const custom = customSource(starterOf(channelOf(lineup, "charlie")).rules);
    const withCustom = withChannel(lineup, "charlie", (c) =>
      copyChannel(c, { source: custom }),
    );
    const wider = [
      { kind: "genre" as const, name: "alpha", extras: NO_EXTRAS },
      { kind: "tag" as const, name: "extra", extras: NO_EXTRAS },
    ];
    const v2 = testCatalog(
      base.recipes.map((r) => {
        switch (r.key) {
          case "alpha":
            return recipeOf("alpha", 110, { sources: wider });
          case "bravo":
            return recipeOf("bravo", 120, { sources: wider });
          case "charlie":
            return recipeOf("charlie", 210, { sources: wider });
          default:
            return r;
        }
      }),
      { version: 2 },
    );
    const next = planOf(withCustom, libraryOf(fills()), v2, { nowMs: 9_000n });
    expect(next.catalogVersion).toBe(2);
    const alpha = starterOf(channelOf(next, "alpha"));
    expect(alpha.rules.sources).toEqual(wider);
    // "the seed is kept"
    expect(alpha.rules.seed).toBe(42n);
    // "the timing is kept"
    expect(alpha.rules.timing).toEqual(
      starterOf(channelOf(lineup, "alpha")).rules.timing,
    );
    expect(channelOf(next, "bravo").source).toEqual(
      channelOf(lineup, "bravo").source,
    );
    expect(channelOf(next, "charlie").source).toEqual(custom);
    expect(channelOf(next, "alpha").onSinceMs).toBe(
      channelOf(lineup, "alpha").onSinceMs,
    );
  });

  it("removedRecipeBecomesCustom", () => {
    const lineup = firstLineup();
    const v2 = testCatalog(
      base.recipes.filter((r) => r.key !== "charlie"),
      {
        version: 2,
        leftovers: TEST_LEFTOVERS.filter((l) => l.key !== "odds"),
      },
    );
    const next = planOf(lineup, libraryOf(fills()), v2);
    const before = channelOf(lineup, "charlie");
    const after = channelOf(next, "charlie");
    expect(after.id).toEqual(LineupIds.starter("charlie"));
    expect(after.source).toEqual(customSource(starterOf(before).rules));
    expect(after).toEqual(copyChannel(before, { source: after.source }));
    // "a removed leftovers channel is kept as it is"
    expect(channelOf(next, "odds")).toEqual(channelOf(lineup, "odds"));
  });

  it("catalogDowngradeChangesNothing", () => {
    const catalog = testCatalog([...base.recipes, recipeOf("scifi", 330)], {
      version: 2,
    });
    const lineup = firstLineup(catalog, { scifi: 0 });
    const older = testCatalog(base.recipes, { version: 1 });
    const next = planOf(
      lineup,
      libraryOf(fills({ scifi: 500 }, catalog), { collectionsSynced: true }),
      older,
    );
    expect(next).toEqual(lineup);
    expect(next.catalogVersion).toBe(2);
  });

  it("newRecipeAtOccupiedNumberDoesNotCollide", () => {
    const lineup = withChannel(firstLineup(), "alpha", (c) =>
      copyChannel(c, { numberOverride: 150 }),
    );
    const v2 = testCatalog(
      [...base.recipes, recipeOf("nova", 150), recipeOf("mars", 160)],
      { version: 2 },
    );
    const next = planOf(lineup, libraryOf(fills({}, v2)), v2, {
      nowMs: 9_000n,
    });
    const nova = channelOf(next, "nova");
    expect(nova.state).toBe("shelf");
    expect(nova.defaultNumber).toBeNull();
    expect(channelNumber(nova)).toBeNull();
    expect(channelNumber(channelOf(next, "alpha"))).toBe(150);
    const mars = channelOf(next, "mars");
    // "a new recipe at a free number that fills turns on"
    expect(mars.state).toBe("on");
    expect(channelNumber(mars)).toBe(160);
    expect(mars.onSinceMs).toBe(9_000n);
    expect(nova.source.kind).toBe("starter");
  });

  it("newerCatalogWaitsForCollections", () => {
    const lineup = firstLineup();
    const wider = [
      { kind: "genre" as const, name: "alpha", extras: NO_EXTRAS },
      { kind: "tag" as const, name: "extra", extras: NO_EXTRAS },
    ];
    const v2 = testCatalog(
      [
        ...base.recipes.map((r) =>
          r.key === "alpha" ? recipeOf("alpha", 110, { sources: wider }) : r,
        ),
        recipeOf("mars", 160),
      ],
      { version: 2 },
    );
    const unsynced = planOf(
      lineup,
      libraryOf(fills({}, v2), { collectionsSynced: false }),
      v2,
      { nowMs: 9_000n },
    );
    // "the catalog waits"
    expect(unsynced.catalogVersion).toBe(1);
    // "no rules change and no recipe is added"
    expect(unsynced.channels).toEqual(lineup.channels);

    const synced = planOf(unsynced, libraryOf(fills({}, v2)), v2, {
      nowMs: 10_000n,
    });
    expect(synced.catalogVersion).toBe(2);
    expect(starterOf(channelOf(synced, "alpha")).rules.sources).toEqual(wider);
    expect(stateOf(synced, "mars")).toBe("on");
    expect(channelOf(synced, "mars").onSinceMs).toBe(10_000n);
  });

  it("aNewerCatalogCanBeToldNotToWaitForCollections", () => {
    const lineup = firstLineup();
    const excluded = [
      { kind: "genre" as const, name: "Kids", extras: NO_EXTRAS },
    ];
    const v2 = testCatalog(
      base.recipes.map((r) =>
        r.key === "alpha"
          ? copyRecipe(recipeOf("alpha", 110), { exclusions: excluded })
          : r,
      ),
      { version: 2 },
    );
    const unsynced = libraryOf(fills({}, v2), { collectionsSynced: false });
    const waiting = LineupPlanner.plan(
      lineup,
      SERVER,
      USER,
      0,
      unsynced,
      NO_NAMES,
      9_000n,
      nextDayStart(9_000n),
      { catalog: v2 },
    );
    // "the default still waits"
    expect(waiting.catalogVersion).toBe(1);
    expect(waiting.channels).toEqual(lineup.channels);

    const told = LineupPlanner.plan(
      lineup,
      SERVER,
      USER,
      0,
      unsynced,
      NO_NAMES,
      9_000n,
      nextDayStart(9_000n),
      { catalog: v2, withoutCollections: true },
    );
    expect(told.catalogVersion).toBe(2);
    expect(starterOf(channelOf(told, "alpha")).rules.exclusions).toEqual(
      excluded,
    );
    expect(starterOf(channelOf(told, "bravo")).rules).toEqual(
      starterOf(channelOf(lineup, "bravo")).rules,
    );
  });

  it("aCollectionPassThatLandsAfterTheGiveUpStillReachesTheStarters", () => {
    const kaijuRecipe = recipeOf("kaiju", 320, { hints: ["Kaiju"] });
    const v1 = testCatalog([...base.recipes, kaijuRecipe]);
    const v2 = testCatalog([...base.recipes, kaijuRecipe], { version: 2 });
    const lineup = firstLineup(v1, { kaiju: QUALIFYING_ITEMS });
    const unsynced = libraryOf(fills({}, v2), { collectionsSynced: false });
    const told = LineupPlanner.plan(
      lineup,
      SERVER,
      USER,
      0,
      unsynced,
      NO_NAMES,
      9_000n,
      nextDayStart(9_000n),
      { catalog: v2, withoutCollections: true },
    );
    expect(told.catalogVersion).toBe(2);
    // "no collection yet"
    expect(starterOf(channelOf(told, "kaiju")).rules.sources).toEqual(
      kaijuRecipe.sources,
    );

    const id = idOf(0xc1);
    const synced = libraryOf(fills({}, v2), {
      collections: [collection(id, { movies: new Set() })],
    });
    const names = new CollectionNames(new Map([[id, "Kaiju"]]));
    const later = planOf(told, synced, v2, { nowMs: 10_000n, names });
    expect(starterOf(channelOf(later, "kaiju")).rules.sources).toEqual([
      ...kaijuRecipe.sources,
      sourceCollection(id),
    ]);
  });

  it("newLeftoversRecipeTurnsOnWhenItsNumberIsFreeAndThereIsRoom", () => {
    const lineup = withChannel(firstLineup(), "alpha", (c) =>
      copyChannel(c, { numberOverride: 150 }),
    );
    const extra = [
      createLeftoversRecipe({
        key: "more-odds",
        name: "More Odds",
        personality: "Synthetic.",
        number: 198,
        maxRating: null,
      }),
      createLeftoversRecipe({
        key: "taken-odds",
        name: "Taken Odds",
        personality: "Synthetic.",
        number: 150,
        maxRating: null,
      }),
    ];
    const v2 = testCatalog(base.recipes, {
      version: 2,
      leftovers: [...TEST_LEFTOVERS, ...extra],
    });
    const next = planOf(lineup, libraryOf(fills()), v2, { nowMs: 9_000n });
    const more = channelOf(next, "more-odds");
    expect(more.state).toBe("on");
    expect(channelNumber(more)).toBe(198);
    expect(more.source).toEqual(
      leftoversSource({ recipeKey: "more-odds", maxRating: null }),
    );
    expect(more.onSinceMs).toBe(9_000n);
    const taken = channelOf(next, "taken-odds");
    // "its number is taken, so it waits for the user"
    expect(taken.state).toBe("shelf");
    expect(channelNumber(taken)).toBeNull();
  });

  // The seat rule (#785): a leftovers channel is always on, so a new one with a number is on at a full lineup too (it used
  // to wait on the shelf at the cap), and the planner's picks are not touched.
  it("newLeftoversRecipeWithANumberIsOnAtACapToo", () => {
    const keys = keyed(48);
    const catalog = testCatalog(keys.map((k, i) => recipeOf(k, 200 + i)));
    const fill = new Map(keys.map((k) => [k, QUALIFYING_ITEMS] as const));
    const lineup = planOf(null, libraryOf(fill), catalog);
    expect(lineup.channels.filter((c) => c.state === "on").length).toBe(
      LineupDefaults.CAP,
    );
    const more = createLeftoversRecipe({
      key: "more-odds",
      name: "More Odds",
      personality: "Synthetic.",
      number: 198,
      maxRating: null,
    });
    const v2 = testCatalog(catalog.recipes, {
      version: 2,
      leftovers: [...TEST_LEFTOVERS, more],
    });
    const next = planOf(lineup, libraryOf(fill), v2);
    expect(stateOf(next, "more-odds")).toBe("on");
    expect(channelNumber(channelOf(next, "more-odds"))).toBe(198);
    expect(next.channels.filter((c) => c.state === "on").length).toBe(
      LineupDefaults.CAP + 1,
    );
  });

  it("newerCatalogUpdatesALeftoversCeiling", () => {
    const lineup = firstLineup();
    const stricter = TEST_LEFTOVERS.map((l) =>
      l.key === "kids-odds"
        ? createLeftoversRecipe({ ...l, maxRating: "G" })
        : l,
    );
    const v2 = testCatalog(base.recipes, { version: 2, leftovers: stricter });
    const next = planOf(lineup, libraryOf(fills()), v2);
    const kids = channelOf(next, "kids-odds");
    expect(kids.source).toEqual(
      leftoversSource({ recipeKey: "kids-odds", maxRating: "G" }),
    );
    // "only the ceiling changes"
    expect(kids).toEqual(
      copyChannel(channelOf(lineup, "kids-odds"), { source: kids.source }),
    );
    expect(channelOf(next, "odds")).toEqual(channelOf(lineup, "odds"));
  });

  // #1004: a rename is a newer catalog; an installed, unedited starter takes the new name and tagline source, and a name the
  // viewer gave a channel stays theirs. The keys, numbers and states do not move.
  it("aNewerCatalogRenamesUneditedStartersAndKeepsTheViewersOwnName", () => {
    const lineup = firstLineup();
    const alpha = LineupIds.starter("alpha");
    const mine = lineup.channels.map((c) =>
      c.id.value === alpha.value
        ? createLineupChannel({ ...c, nameOverride: "My Alpha" })
        : c,
    );
    const renamed = base.recipes.map((rc) =>
      rc.key === "alpha" || rc.key === "bravo"
        ? createRecipe({ ...rc, name: `New ${rc.key}` })
        : rc,
    );
    const v2 = testCatalog(renamed, { version: 2 });
    const next = planOf(
      createLineup({ ...lineup, channels: mine }),
      libraryOf(fills()),
      v2,
    );
    const nameOf = (key: string) => starterOf(channelOf(next, key)).rules.name;
    expect(nameOf("bravo")).toBe("New bravo");
    expect(nameOf("alpha")).toBe("New alpha");
    expect(channelOf(next, "alpha").nameOverride).toBe("My Alpha");
    expect(channelOf(next, "bravo").nameOverride).toBeNull();
    expect(next.channels.map((c) => [c.id.value, channelNumber(c)])).toEqual(
      lineup.channels.map((c) => [c.id.value, channelNumber(c)]),
    );
    expect(next.channels.map((c) => c.state)).toEqual(
      lineup.channels.map((c) => c.state),
    );
  });

  it("aGrownUpRecipeWhoseWholePoolIsChildrensRatedRanksAsEmpty", () => {
    const four = testCatalog([
      ...five.slice(0, 4).map(([k, n]) => recipeOf(k, n)),
      recipeOf("tots", 10),
    ]);
    const lib = libraryOf(fills({}, four));
    const tvY: RuleSnapshot = {
      ...lib,
      items: lib.items.map((it) =>
        it.genres.includes("Kids") ? it : kidRated(it),
      ),
    };
    // Only "tots" qualifies, so the lineup does not finalise; with G ratings the same library finalises.
    expect(planOf(null, tvY, four).finalised).toBe(false);
    expect(planOf(null, libraryOf(fills({}, four)), four).finalised).toBe(true);
  });

  // kid-hold-6: a TV-Y rating alone is family; a kids tag next to it makes the item kids tier.
  function kidRated(item: RuleItem): RuleItem {
    return { ...item, officialRating: "TV-Y", tags: [...item.tags, "kids"] };
  }

  function rankedFor(snap: RuleSnapshot): string[] {
    const planning = new Planning({
      serverId: SERVER,
      offset: 0,
      snapshot: snap,
      collections: NO_NAMES,
      catalog: base,
      nowMs: 1_000n,
      boundaryMs: nextDayStart(1_000n),
    });
    const candidates = base.recipes.map(
      (r) => [r, planning.resolve(r)] as const,
    );
    return planning.ranked(candidates).map((r) => r.key);
  }

  it("rankedLeavesOutAGrownUpRecipeWhoseWholePoolIsChildrensRatedAndKeepsItWhenRatedG", () => {
    const rated = libraryOf(fills());
    const tvY: RuleSnapshot = {
      ...rated,
      items: rated.items.map((it) =>
        it.genres.includes("Kids") ? it : kidRated(it),
      ),
    };
    expect(rankedFor(tvY)).toEqual(["tots"]);
    const all = rankedFor(rated);
    expect(fiveKeys.every((k) => all.includes(k))).toBe(true);
  });
});
