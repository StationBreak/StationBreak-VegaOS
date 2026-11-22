// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { POOL_OPEN } from "../../poolPolicy";
import { NO_LIBRARY, copyRecipe } from "../../../testing/catalogFixtures";
import { CATALOG_V2_RECIPES } from "../../../testing/catalogV2Recipes";
import { episode, idOf, movie, snapshot } from "../../../testing/snapshots";
import { CollectionNames, type RuleItem } from "../../../model/types";
import { epochMs } from "../../../model/schedule";
import { autoSeed } from "../../../primitives/seeds";
import {
  NO_EXTRAS,
  matchesStudiosByFold2,
  orderingMode,
  requiredVersion,
  spreadsDayEnd,
  usesStudios,
  type Source,
} from "../../../rules/types";
import type { OrderingMode } from "../../../rules/vocabulary";
import { evaluatePool } from "../../poolEvaluator";
import {
  airableRuntimeMs,
  schedulerSettingsFromRules,
} from "../../schedulerSettingsFromRules";
import { LibraryNames } from "../libraryNames";
import { createRecipe, type Band, type Recipe } from "../recipe";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";

// Ported from RecipeResolverTest.kt. `NO_LIBRARY` and `recipeOf` are the TestCatalog.kt helpers in
// `testing/catalogFixtures`; `toSchedulerSettings` is `schedulerSettingsFromRules`, and `PoolEvaluator.evaluate` is
// `evaluatePool`.

const server = idOf(0x5e);
const noCollections = new CollectionNames(new Map());

const genre = (name: string): Source => ({
  kind: "genre",
  name,
  extras: NO_EXTRAS,
});
const collectionSource = (n: number): Source => ({
  kind: "collection",
  id: idOf(n),
  extras: NO_EXTRAS,
});

function recipe(
  o: {
    hints?: readonly string[];
    ordering?: OrderingMode | null;
    maxRating?: string | null;
    band?: Band;
    number?: number;
  } = {},
): Recipe {
  return createRecipe({
    key: "test-channel",
    name: "Test Channel",
    personality: "Synthetic.",
    band: o.band ?? "general",
    number: o.number ?? 110,
    optIn: false,
    sources: [
      genre("Comedy"),
      { kind: "tag", name: "sitcom", extras: NO_EXTRAS },
    ],
    exclusions: [genre("Horror")],
    maxRating: o.maxRating ?? null,
    ordering: o.ordering ?? null,
    collectionHints: o.hints ?? [],
  });
}

// One item per source and per bad rating, so every source of the recipe is exercised.
function badItemsMatching(kid: Recipe): RuleItem[] {
  const ratings: (string | null)[] = ["", "NR", "Not Rated", "pg-13", null];
  let n = 0x1000;
  const out: RuleItem[] = [];
  for (const source of kid.sources) {
    const genres = source.kind === "genre" ? [source.name] : [];
    const tags = source.kind === "tag" ? [source.name] : [];
    const year = source.kind === "yearRange" ? source.from : null;
    for (const rating of ratings) {
      out.push(movie(idOf(n++), { rating, genres, tags, year }));
    }
    // A well-rated episode of a series the snapshot does not have is still blocked.
    const ghostSeries = idOf(0x9000 + n);
    out.push(
      episode(idOf(n++), ghostSeries, { rating: "G", genres, tags, year }),
    );
  }
  return out;
}

describe("RecipeResolver", () => {
  it("everyCatalogTwoStarterResolvesAgainstAnEmptyLibraryAtFormat5", () => {
    // Catalog 2's recipes, which lineups from before the swap hold, are plain (they need only 1), and are written
    // at 5 all the same: a resolved starter has the floor of a new channel (the spread day end).
    for (const r of CATALOG_V2_RECIPES) {
      const rules = RecipeResolver.resolve(
        r,
        server,
        0,
        noCollections,
        NO_LIBRARY,
      );
      expect({
        key: r.key,
        required: requiredVersion(rules),
        version: rules.formatVersion,
      }).toEqual({ key: r.key, required: 1, version: 5 });
      expect({ key: r.key, sources: rules.sources }).toEqual({
        key: r.key,
        sources: r.sources,
      });
    }
  });

  it("everyCatalogStarterResolvesAgainstAnEmptyLibraryAtFormat5", () => {
    // With no names in the library no anchor or theme studio adds a source.
    for (const r of StarterCatalog.recipes) {
      const rules = RecipeResolver.resolve(
        r,
        server,
        0,
        noCollections,
        NO_LIBRARY,
      );
      expect({
        key: r.key,
        version: rules.formatVersion,
        mode: orderingMode(rules),
        sources: rules.sources,
      }).toEqual({
        key: r.key,
        version: 5,
        mode: "curated",
        sources: r.sources,
      });
    }
  });

  it("resolveSetsNameSeedSourcesCeilingAndTiming", () => {
    const r = recipe({
      maxRating: "PG",
      band: "kids",
      number: 10,
      ordering: "chronological",
    });
    const rules = RecipeResolver.resolve(
      r,
      server,
      -300,
      noCollections,
      NO_LIBRARY,
    );
    expect(rules.name).toBe("Test Channel");
    expect(rules.seed).toBe(autoSeed(server, "recipe", "test-channel"));
    expect(rules.sources).toEqual(r.sources);
    expect(rules.exclusions).toEqual(r.exclusions);
    expect(rules.maxRating).toBe("PG");
    expect(orderingMode(rules)).toBe("chronological");
    expect(rules.timing.broadcastDay.start).toBe("06:00");
    expect(rules.timing.broadcastDay.utcOffsetMinutes).toBe(-300);
    expect(rules.timing.graceHours).toBeNull();
    expect(rules.timing.epochHours).toBeNull();
  });

  it("noOrderingLeavesTheFieldOut", () => {
    expect(
      RecipeResolver.resolve(recipe(), server, 0, noCollections, NO_LIBRARY)
        .ordering,
    ).toBeNull();
  });

  it("hintMatchesEveryCollectionWithThatName", () => {
    const names = new CollectionNames(
      new Map([
        [idOf(3), "KAIJU"],
        [idOf(1), "kaiju"],
        [idOf(2), "Other"],
        [idOf(4), "Kaiju"],
      ]),
    );
    const rules = RecipeResolver.resolve(
      recipe({ hints: ["Kaiju", "kaiju"] }),
      server,
      0,
      names,
      NO_LIBRARY,
    );
    const hinted = [1, 3, 4].map(collectionSource);
    expect(rules.sources).toEqual([...recipe().sources, ...hinted]);
  });

  it("noMatchingCollectionAddsNothing", () => {
    const names = new CollectionNames(new Map([[idOf(1), "Other"]]));
    const rules = RecipeResolver.resolve(
      recipe({ hints: ["Kaiju"] }),
      server,
      0,
      names,
      NO_LIBRARY,
    );
    expect(rules.sources).toEqual(recipe().sources);
  });

  it("kidRecipesBlockUnratedAndUnknown", () => {
    const kids = StarterCatalog.recipes.filter((r) => r.kidSafe);
    expect(kids.length).toBeGreaterThan(0);
    for (const kid of kids) {
      const rules = RecipeResolver.resolve(
        kid,
        server,
        0,
        noCollections,
        NO_LIBRARY,
      );
      const items = badItemsMatching(kid);
      const snap = snapshot({
        items: [...items].sort((a, b) =>
          a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0,
        ),
      });
      // Not vacuous: without the ceiling (and the filters) the recipe's sources do select the items.
      const open = evaluatePool(
        { ...rules, maxRating: null, exclusions: null, filters: null },
        snap,
        POOL_OPEN,
      );
      // "the synthetic items must match the sources"
      expect({ key: kid.key, count: open.items.length }).toEqual({
        key: kid.key,
        count: items.length,
      });
      const pool = evaluatePool(rules, snap, POOL_OPEN);
      // "the ceiling must block every bad item"
      expect({ key: kid.key, items: pool.items }).toEqual({
        key: kid.key,
        items: [],
      });
      // The ceiling alone, not a filter of the recipe (catalog 3 has some), blocks them.
      const unfiltered = evaluatePool(
        { ...rules, filters: null },
        snap,
        POOL_OPEN,
      );
      expect({ key: kid.key, items: unfiltered.items }).toEqual({
        key: kid.key,
        items: [],
      });
    }
  });

  it("leftoversSettingsEqualsAnEquivalentResolvedRecipe", () => {
    const left = StarterCatalog.leftovers.find((l) => l.number === 199);
    if (left === undefined) throw new Error("no leftovers channel 199");
    const equivalent = copyRecipe(recipe(), { key: left.key, ordering: null });
    const resolved = schedulerSettingsFromRules(
      RecipeResolver.resolve(
        equivalent,
        server,
        345,
        noCollections,
        NO_LIBRARY,
      ),
    );
    // Held once recipes resolve at 5 too (the spread day end): a leftovers channel always gathers.
    const expected = { ...resolved, leftover: "Gather" as const };
    expect(RecipeResolver.leftoversSettings(left, server, 345)).toEqual(
      expected,
    );
  });

  it("leftoversGather", () => {
    for (const left of StarterCatalog.leftovers) {
      expect(RecipeResolver.leftoversSettings(left, server, 0).leftover).toBe(
        "Gather",
      );
    }
  });

  // Task 6 (the spread day end): every starter is written at 5, a floor over ADR-0026's write version, so a studio
  // starter is at 5 (and matched under studio fold 2) whatever the format 4 gate says.
  it("everyStarterResolvesAtVersion5", () => {
    const plain = RecipeResolver.resolve(
      recipe(),
      server,
      0,
      noCollections,
      NO_LIBRARY,
    );
    expect(plain.formatVersion).toBe(5);
    expect(spreadsDayEnd(plain)).toBe(true);
    const studio: Source = {
      kind: "studio",
      name: "Studio A",
      extras: NO_EXTRAS,
    };
    const withStudio = copyRecipe(recipe(), { sources: [studio] });
    for (const gate of [false, true]) {
      const rules = RecipeResolver.resolve(
        withStudio,
        server,
        0,
        noCollections,
        NO_LIBRARY,
        gate,
      );
      expect({ gate, version: rules.formatVersion }).toEqual({
        gate,
        version: 5,
      });
      expect({ gate, fold2: matchesStudiosByFold2(rules) }).toEqual({
        gate,
        fold2: true,
      });
    }
    // Every catalog starter, as the app resolves it, and a studio one among them.
    const studioFilm = movie(idOf(1), { studios: ["Hanna-Barbera"] });
    const names = new LibraryNames(
      snapshot({ items: [studioFilm] }),
      noCollections,
    );
    let studios = 0;
    for (const r of StarterCatalog.recipes) {
      const rules = RecipeResolver.resolve(r, server, 0, noCollections, names);
      expect({
        key: r.key,
        version: rules.formatVersion,
        spread: spreadsDayEnd(rules),
      }).toEqual({ key: r.key, version: 5, spread: true });
      if (usesStudios(rules)) studios++;
    }
    // "a catalog starter with a studio feature"
    expect(studios > 0).toBe(true);
  });

  it("airableRuntimeSumsOnlyAirableItems", () => {
    const settings = RecipeResolver.leftoversSettings(
      StarterCatalog.leftovers[0],
      server,
      0,
    );
    const ok = { ...movie(idOf(1)).item, runtimeMs: 1_000_000n };
    const tooShort = { ...ok, id: idOf(2), runtimeMs: 59_999n };
    const tooLong = { ...ok, id: idOf(3), runtimeMs: epochMs(settings) + 1n };
    const edge = { ...ok, id: idOf(4), runtimeMs: epochMs(settings) };
    expect(airableRuntimeMs([ok, tooShort, tooLong, edge], settings)).toBe(
      1_000_000n + epochMs(settings),
    );
  });

  // Not in the Kotlin tests: the constants the resolver and the lineup day read.
  it("theDayIsTwentyFourHoursAndTheBudgetIsTheHalfFileShare", () => {
    expect(RecipeResolver.DAY_MS).toBe(86_400_000n);
    expect(RecipeResolver.STARTER_RULES_BUDGET_BYTES).toBe(
      Math.floor(524_288 / (120 + 50)),
    );
  });
});
