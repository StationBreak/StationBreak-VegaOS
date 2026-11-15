// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { SERVER, copyRecipe, recipeOf } from "../../../testing/catalogFixtures";
import { idOf, movie, series, snapshot } from "../../../testing/snapshots";
import {
  CollectionNames,
  type CanonicalId,
  type RuleSnapshot,
} from "../../../model/types";
import {
  NO_EXTRAS,
  orderingMode,
  requiredVersion,
  writeVersion,
  type ChannelRules,
  type Filters,
  type Source,
} from "../../../rules/types";
import { writeRules } from "../../../rules/writer";
import { LibraryNames } from "../libraryNames";
import { createRecipe, type Recipe } from "../recipe";
import { RecipeResolver } from "../recipeResolver";
import {
  containsMatcher,
  exactMatcher,
  prefixMatcher,
  type Anchor,
  type FormatPromise,
  type Theme,
} from "../theme";

// Ported from RecipeResolverThemeTest.kt. The two `println` lines that report how many sources fit are left out.

const collectionNames = new CollectionNames(
  new Map([
    [idOf(5), "Box Set 1 Collection"],
    [idOf(4), "Box Set 2"],
    [idOf(6), "Unrelated"],
  ]),
);

const library = snapshot({
  items: [
    { ...movie(idOf(40), { studios: ["Studio B"] }), name: "Film 1" },
    movie(idOf(41), { studios: ["Studio A"] }),
  ],
  series: [{ ...series(idOf(20)), name: "Show A" }],
});

const genre = (name: string): Source => ({
  kind: "genre",
  name,
  extras: NO_EXTRAS,
});
const studio = (name: string): Source => ({
  kind: "studio",
  name,
  extras: NO_EXTRAS,
});
const collectionSource = (id: CanonicalId): Source => ({
  kind: "collection",
  id,
  extras: NO_EXTRAS,
});

function themed(
  theme: Theme,
  sources: readonly Source[] = [genre("Comedy")],
  filters: Filters | null = null,
): Recipe {
  return createRecipe({
    key: "themed",
    name: "Themed",
    personality: "Synthetic.",
    band: "general",
    number: 120,
    optIn: false,
    sources,
    exclusions: [],
    maxRating: null,
    ordering: "curated",
    collectionHints: [],
    filters,
    theme,
  });
}

function resolve(
  recipe: Recipe,
  names: CollectionNames = collectionNames,
  snap: RuleSnapshot = library,
): ChannelRules {
  return RecipeResolver.resolve(
    recipe,
    SERVER,
    0,
    names,
    new LibraryNames(snap, names),
  );
}

function themeOf(
  anchors: readonly Anchor[],
  themeStudios: Theme["themeStudios"],
  format: FormatPromise | null,
  animeOnly: boolean,
): Theme {
  return { anchors, themeStudios, format, animeOnly };
}

// Kotlin `Filters(genres = ..., null, null, null, null, null, tags = ...)`: the first six are yearFrom, yearTo,
// minRuntimeMinutes, maxRuntimeMinutes and kind, so only `genres` and `tags` are set.
function filtersOf(
  genres: readonly string[] | null,
  tags: readonly string[] | null,
): Filters {
  return {
    genres,
    yearFrom: null,
    yearTo: null,
    minRuntimeMinutes: null,
    maxRuntimeMinutes: null,
    kind: null,
    extras: NO_EXTRAS,
    yearsExtras: NO_EXTRAS,
    runtimeExtras: NO_EXTRAS,
    tags,
    studios: null,
    notGenres: null,
    episodeMinRuntimeMinutes: null,
    episodeMaxRuntimeMinutes: null,
    movieMinRuntimeMinutes: null,
    movieMaxRuntimeMinutes: null,
    episodeRuntimeExtras: NO_EXTRAS,
    movieRuntimeExtras: NO_EXTRAS,
  };
}

// What the rules take in the lineup file: the rules text as a JSON string.
function fileBytes(rules: ChannelRules): number {
  return new TextEncoder().encode(JSON.stringify(writeRules(rules))).length;
}

const plainTheme = themeOf([], [], null, false);
const comedy: readonly Source[] = [genre("Comedy")];

const manyCollections = new CollectionNames(
  new Map(
    Array.from({ length: 300 }, (_, i): [CanonicalId, string] => [
      idOf(0x1000 + i + 1),
      "Box Set  Collection",
    ]),
  ),
);
const boxSets: Anchor = {
  kind: "collection",
  match: prefixMatcher("box set"),
};

describe("RecipeResolverTheme", () => {
  it("anchorsAndThemeStudiosBecomeSources", () => {
    const theme = themeOf(
      [
        { kind: "collection", match: prefixMatcher("box set") },
        { kind: "title", match: exactMatcher("Show A") },
        { kind: "studio", match: exactMatcher("Studio A") },
        { kind: "title", match: exactMatcher("show a") },
      ],
      [containsMatcher("studio b")],
      null,
      false,
    );
    const rules = resolve(themed(theme));
    expect(rules.sources).toEqual([
      genre("Comedy"),
      collectionSource(idOf(4)),
      collectionSource(idOf(5)),
      { kind: "series", id: idOf(20), extras: NO_EXTRAS },
      studio("studio a"),
      studio("studio b"),
    ]);
  });

  it("householdCollectionsStayInTheRules", () => {
    const theme = themeOf(
      [{ kind: "collection", match: exactMatcher("box set 2") }],
      [],
      null,
      false,
    );
    expect(resolve(themed(theme)).sources).toEqual([
      genre("Comedy"),
      collectionSource(idOf(4)),
    ]);
  });

  it("aThemedRecipeNeedsFormatThreeIsWrittenAt5AndCurated", () => {
    const filters = filtersOf(["Comedy"], ["tag a"]);
    const rules = resolve(
      themed(themeOf([], [], "films", false), [genre("Comedy")], filters),
    );
    expect(requiredVersion(rules)).toBe(3);
    expect(rules.formatVersion).toBe(5);
    expect(orderingMode(rules)).toBe("curated");
    expect(rules.filters).toEqual(filters);
  });

  // ADR-0026 and Task 6: a starter with a studio source would be written at 3 while the gate is off and at 4 once it
  // has passed, and the floor of 5 is over both, so it is at 5 (studio fold 2) either way; so is one without a
  // studio feature.
  it("aStudioStarterIsWrittenAt5WhateverTheGate", () => {
    const theme = themeOf(
      [{ kind: "studio", match: exactMatcher("Studio A") }],
      [],
      null,
      false,
    );
    const recipe = themed(theme);
    const names = new LibraryNames(library, collectionNames);
    const before = RecipeResolver.resolve(
      recipe,
      SERVER,
      0,
      collectionNames,
      names,
      false,
    );
    expect(before.sources.some((source) => source.kind === "studio")).toBe(
      true,
    );
    expect(before.formatVersion).toBe(5);
    // ADR-0026's alone.
    expect(writeVersion(before, null, false)).toBe(3);
    const after = RecipeResolver.resolve(
      recipe,
      SERVER,
      0,
      collectionNames,
      names,
      true,
    );
    expect(after.formatVersion).toBe(5);
    // The app's default.
    expect(resolve(recipe)).toEqual(after);
    // The gate changes nothing.
    expect(after).toEqual(before);
    const plain = themed(themeOf([], [], "films", false));
    const plainAfter = RecipeResolver.resolve(
      plain,
      SERVER,
      0,
      collectionNames,
      names,
      true,
    );
    expect(plainAfter.formatVersion).toBe(5);
  });

  it("aRecipeThatResolvesToMoreSourcesThanTheBudgetKeepsTheFirstOnesThatFit", () => {
    const theme = themeOf([boxSets], [], null, false);
    const rules = resolve(themed(theme), manyCollections);
    const kept = rules.sources.length;
    // "the byte budget binds before the count"
    expect(kept >= 2 && kept < RecipeResolver.MAX_STARTER_SOURCES).toBe(true);
    expect(rules.sources[0]).toEqual(genre("Comedy"));
    expect(rules.sources[1]).toEqual(collectionSource(idOf(0x1000 + 1)));
    expect(rules.sources[kept - 1]).toEqual(
      collectionSource(idOf(0x1000 + kept - 1)),
    );
    expect(fileBytes(rules)).toBeLessThanOrEqual(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
    // One more would not fit: the stop is the budget's, not an early one.
    const one = {
      ...rules,
      sources: [...rules.sources, collectionSource(idOf(0x1000 + kept))],
    };
    expect(fileBytes(one)).toBeGreaterThan(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
  });

  it("thirtyCharacterStudioNamesFitTheBudgetAndAreCutBeforeAnchors", () => {
    const studios = Array.from({ length: 100 }, (_, i) =>
      studio(`Studio ${String(i + 1).padStart(3, "0")} `.padEnd(30, "x")),
    );
    const theme = themeOf([boxSets], [], null, false);
    const rules = resolve(
      themed(theme, [...comedy, ...studios]),
      manyCollections,
    );
    expect(fileBytes(rules)).toBeLessThanOrEqual(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
    expect(rules.sources.length).toBeLessThanOrEqual(
      RecipeResolver.MAX_STARTER_SOURCES,
    );
    expect(rules.sources[0]).toEqual(genre("Comedy"));
    // The recipe's own sources come first and use the budget; the collection anchors after them are cut.
    expect(rules.sources.slice(1)).toEqual(
      studios.slice(0, rules.sources.length - 1),
    );
    const alone = resolve(themed(plainTheme, [...comedy, ...studios]));
    expect(alone.sources).toEqual(rules.sources);
  });

  it("longNonAsciiStudioNamesStillFitTheBudget", () => {
    const long = Array.from({ length: 40 }, (_, i) =>
      studio("é".repeat(200) + String(i + 1)),
    );
    const rules = resolve(themed(plainTheme, [...comedy, ...long]));
    expect(rules.sources.length).toBeGreaterThanOrEqual(1);
    expect(fileBytes(rules)).toBeLessThanOrEqual(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
  });

  // Each source is measured on its own: names the file escapes (quotes, backslashes) and non-ASCII still add up to
  // the exact size of the whole, so the cut is at the budget and not before it.
  it("escapedNamesAreMeasuredSourceBySource", () => {
    const odd = Array.from({ length: 80 }, (_, i) =>
      studio(`Studio "${i + 1}" \\ é`.padEnd(40, "q")),
    );
    const rules = resolve(themed(plainTheme, [...comedy, ...odd]));
    const kept = rules.sources.length;
    expect(kept >= 2 && kept < odd.length).toBe(true);
    expect(fileBytes(rules)).toBeLessThanOrEqual(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
    const one = { ...rules, sources: [...rules.sources, odd[kept - 1]] };
    expect(fileBytes(one)).toBeGreaterThan(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
  });

  it("theSourceCountStillBoundsTinySources", () => {
    const tiny: Source[] = Array.from({ length: 100 }, (_, i) => ({
      kind: "tag",
      name: `t${i + 1}`,
      extras: NO_EXTRAS,
    }));
    const rules = resolve(themed(themeOf([], [], null, false), tiny));
    expect(rules.sources.length).toBeLessThanOrEqual(
      RecipeResolver.MAX_STARTER_SOURCES,
    );
    expect(fileBytes(rules)).toBeLessThanOrEqual(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
  });

  it("anUnthemedRecipeResolvesAsBefore", () => {
    const plain = recipeOf("plain", 110, { hints: ["box set 2"] });
    const rules = resolve(plain);
    expect(requiredVersion(rules)).toBe(1);
    // Written at the floor.
    expect(rules.formatVersion).toBe(5);
    expect(rules.sources).toEqual([
      ...plain.sources,
      collectionSource(idOf(4)),
    ]);
    expect(rules.ordering).toBeNull();
    expect(rules.filters).toBeNull();
  });

  it("rulesStayPinnedWhileNamesAreUnchanged", () => {
    const theme = themeOf(
      [
        { kind: "collection", match: prefixMatcher("box set") },
        { kind: "title", match: containsMatcher("a") },
      ],
      [containsMatcher("studio")],
      null,
      false,
    );
    const r = themed(theme);
    const flipped = new Map(
      [...collectionNames.ids].reverse().map((id): [CanonicalId, string] => {
        const name = collectionNames.get(id);
        if (name === null) throw new Error("Required value was null.");
        return [id, name];
      }),
    );
    const reversedNames = new CollectionNames(flipped);
    const reversed = snapshot({
      items: [...library.items].reverse(),
      series: [...library.series.values()].reverse(),
    });
    expect(resolve(r, reversedNames, reversed)).toEqual(resolve(r));
  });

  it("aThemedRecipeMustBeCuratedAndHaveNoHints", () => {
    const theme = themeOf([], [], null, false);
    expect(() => copyRecipe(themed(theme), { ordering: "shuffle" })).toThrow(
      RangeError,
    );
    expect(() => copyRecipe(themed(theme), { collectionHints: ["x"] })).toThrow(
      RangeError,
    );
  });

  it("themeGenresAndTagsComeFromSourcesThenFilters", () => {
    const filters = filtersOf(["Drama", "Comedy"], ["t2", "t1"]);
    const r = themed(
      themeOf([], [], null, false),
      [
        genre("Comedy"),
        { kind: "tag", name: "t1", extras: NO_EXTRAS },
        studio("Studio A"),
        { kind: "yearRange", from: 1980, to: 1989, extras: NO_EXTRAS },
      ],
      filters,
    );
    expect(r.themeGenres).toEqual(["Comedy", "Drama"]);
    expect(r.themeTags).toEqual(["t1", "t2"]);
    expect(r.guestOnly).toBe(true);
    expect(r.curated).toBe(true);
  });

  it("anotherSpellingOfAStudioLeavesTheRulesEqual", () => {
    const theme = themeOf([], [containsMatcher("studio")], null, false);
    const r = themed(theme);
    const extra = movie(idOf(42), { studios: ["STUDIO a"] });
    const more = snapshot({
      items: [...library.items, extra],
      series: [...library.series.values()],
    });
    expect(resolve(r, collectionNames, more)).toEqual(resolve(r));
  });

  it("studioSourcesAreUniqueByFoldedName", () => {
    const theme = themeOf(
      [{ kind: "studio", match: exactMatcher("studio a") }],
      [],
      null,
      false,
    );
    const rules = resolve(themed(theme, [studio("Studio A")]));
    expect(rules.sources).toEqual([studio("Studio A")]);
  });

  it("anchorsSurviveTheCapWhenThemeStudiosOverflowIt", () => {
    const studios = Array.from(
      { length: 300 },
      (_, i) => `Studio ${String(i + 1).padStart(3, "0")}`,
    );
    const big = snapshot({
      items: studios.map((s, i) => movie(idOf(0x100 + i), { studios: [s] })),
    });
    const anchor: Anchor = {
      kind: "collection",
      match: exactMatcher("box set 2"),
    };
    const theme = themeOf([anchor], [prefixMatcher("studio ")], null, false);
    const rules = resolve(themed(theme), collectionNames, big);
    expect(rules.sources.length).toBeLessThanOrEqual(
      RecipeResolver.MAX_STARTER_SOURCES,
    );
    expect(fileBytes(rules)).toBeLessThanOrEqual(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
    // "the anchor first, theme studios after"
    expect(rules.sources.slice(2).every((s) => s.kind === "studio")).toBe(true);
    expect(rules.sources[1]).toEqual(collectionSource(idOf(4)));
  });
});
