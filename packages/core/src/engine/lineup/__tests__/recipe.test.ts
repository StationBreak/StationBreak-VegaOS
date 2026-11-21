// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { NO_EXTRAS, type Filters, type Source } from "../../../rules/types";
import type { OrderingMode } from "../../../rules/vocabulary";
import {
  bandOf,
  BAND_NUMBERS,
  createLeftoversRecipe,
  createRecipe,
  type Band,
  type Recipe,
} from "../recipe";
import { containsMatcher } from "../theme";

// Ported from the Recipe-only tests of StarterCatalogTest.kt (aRecipeNeedsAValidKeyANumberInItsBandAndAPortableSource,
// aRecipeIsKidSafeExactlyWhenItHasACeiling, aKidRecipeCeilingIsOnTheLadderAndNoHigherThanPg,
// aNonPortableExclusionIsRejected, leftoversAreStrictAboutNumberAndCeiling) and RecipeResolverThemeTest.kt
// (aThemedRecipeMustBeCuratedAndHaveNoHints, themeGenresAndTagsComeFromSourcesThenFilters). Skipped here: every other test
// in those files needs the catalog, the resolver or the planner. Band.of and the band ranges are not tested in Kotlin
// directly; the cases at the end are new and pin the Band table.

function genre(name: string): Source {
  return { kind: "genre", name, extras: NO_EXTRAS };
}

function tag(name: string): Source {
  return { kind: "tag", name, extras: NO_EXTRAS };
}

function studio(name: string): Source {
  return { kind: "studio", name, extras: NO_EXTRAS };
}

function yearRange(from: number, to: number): Source {
  return { kind: "yearRange", from, to, extras: NO_EXTRAS };
}

function library(): Source {
  return { kind: "library", id: "0".repeat(32), extras: NO_EXTRAS };
}

interface SampleOptions {
  key?: string;
  band?: Band;
  number?: number;
  maxRating?: string | null;
  sources?: readonly Source[];
}

function sample(o: SampleOptions = {}): Recipe {
  return createRecipe({
    key: o.key ?? "sample",
    name: "Sample",
    personality: "A sample.",
    band: o.band ?? "general",
    number: o.number ?? 150,
    optIn: false,
    sources: o.sources ?? [genre("Comedy")],
    exclusions: [],
    maxRating: o.maxRating === undefined ? null : o.maxRating,
    ordering: null,
    collectionHints: [],
  });
}

function themed(
  sources: readonly Source[] = [genre("Comedy")],
  filters: Filters | null = null,
  ordering: OrderingMode | null = "curated",
  collectionHints: readonly string[] = [],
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
    ordering,
    collectionHints,
    filters,
    theme: {
      anchors: [],
      themeStudios: [containsMatcher("studio")],
      format: null,
      animeOnly: false,
    },
  });
}

function filtersOf(genres: string[] | null, tags: string[] | null): Filters {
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

describe("Recipe", () => {
  it("aRecipeNeedsAValidKeyANumberInItsBandAndAPortableSource", () => {
    expect(() => sample({ key: "Bad Key" })).toThrow(
      new RangeError("The recipe key is not valid"),
    );
    expect(() => sample({ key: "" })).toThrow(
      new RangeError("The recipe key is not valid"),
    );
    expect(() => sample({ number: 99 })).toThrow(
      new RangeError("The number is outside the band"),
    );
    expect(() => sample({ sources: [] })).toThrow(
      new RangeError("A recipe needs a source"),
    );
    expect(() => sample({ sources: [library()] })).toThrow(
      new RangeError("A recipe uses genre, tag, studio, year range"),
    );
  });

  it("aRecipeIsKidSafeExactlyWhenItHasACeiling", () => {
    const message =
      "A young-band recipe has a rating ceiling, any other has none";
    expect(() => sample({ band: "kids", number: 5, maxRating: null })).toThrow(
      new RangeError(message),
    );
    expect(() =>
      sample({ band: "general", number: 150, maxRating: "PG" }),
    ).toThrow(new RangeError(message));
    expect(() =>
      sample({ band: "family", number: 40, maxRating: null }),
    ).toThrow(new RangeError(message));
    expect(sample({ band: "kids", number: 5, maxRating: "G" }).kidSafe).toBe(
      true,
    );
  });

  // A deliberate divergence from the reference (#221): its createRecipe only holds a young-band recipe to the band's
  // limit, so a kid-safe key kept outside the Kids band could carry TV-14 (Teen) or, in General, none. Here a kid-safe
  // recipe always has a ceiling of PG or lower, wherever its number sits.
  it("aKidSafeKeyOutsideTheKidsBandStillNeedsACeilingOfPgOrLower", () => {
    const keep = (
      key: string,
      band: Band,
      number: number,
      maxRating: string | null,
    ) => sample({ key, band, number, maxRating });
    const limit = new RangeError(
      "A kid-safe recipe has a ceiling of PG or lower",
    );
    expect(() => keep("tall-tales-club", "teen", 72, "TV-14")).toThrow(limit);
    expect(() => keep("tiny-chefs", "general", 150, null)).toThrow(limit);
    // As shipped: a PG or lower ceiling in the Family and Teen bands.
    expect(keep("tall-tales-club", "teen", 72, "PG").kidSafe).toBe(true);
    expect(keep("tiny-chefs", "teen", 80, "G").kidSafe).toBe(true);
    expect(keep("lights-out", "family", 44, "TV-Y").kidSafe).toBe(true);
  });

  it("aKidRecipeCeilingIsOnTheLadderAndNoHigherThanPg", () => {
    const kids = (rating: string): Recipe =>
      sample({ band: "kids", number: 5, maxRating: rating });
    for (const rating of ["TV-Y", "G", "TV-Y7-FV", "TV-PG", "PG"]) {
      expect(kids(rating).maxRating).toBe(rating);
    }
    for (const rating of ["PG-13", "TV-14", "R", "TV-MA"]) {
      expect(() => kids(rating)).toThrow(
        new RangeError("The ceiling is above the band's limit"),
      );
    }
    for (const rating of ["pg", "PG-14", ""]) {
      expect(() => kids(rating)).toThrow(
        new RangeError("The rating ceiling is not on the ladder"),
      );
    }
  });

  it("aNonPortableExclusionIsRejected", () => {
    expect(() =>
      createRecipe({
        key: "x",
        name: "X",
        personality: "x",
        band: "general",
        number: 150,
        optIn: false,
        sources: [genre("Comedy")],
        exclusions: [library()],
        maxRating: null,
        ordering: null,
        collectionHints: [],
      }),
    ).toThrow(new RangeError("A recipe uses genre, tag, studio, year range"));
  });

  it("aThemedRecipeMustBeCuratedAndHaveNoHints", () => {
    expect(() => themed([genre("Comedy")], null, "shuffle")).toThrow(
      new RangeError("A themed recipe is programmed (curated)"),
    );
    expect(() => themed([genre("Comedy")], null, "curated", ["x"])).toThrow(
      new RangeError("A themed recipe has no collection hints"),
    );
  });

  it("themeGenresAndTagsComeFromSourcesThenFilters", () => {
    const recipe = themed(
      [genre("Comedy"), tag("t1"), studio("Studio A"), yearRange(1980, 1989)],
      filtersOf(["Drama", "Comedy"], ["t2", "t1"]),
    );
    expect(recipe.themeGenres).toEqual(["Comedy", "Drama"]);
    expect(recipe.themeTags).toEqual(["t1", "t2"]);
    expect(recipe.guestOnly).toBe(true);
    expect(recipe.curated).toBe(true);
  });

  it("a plain recipe has no theme, no filters and no guest-only source", () => {
    const recipe = sample();
    expect(recipe.theme).toBeNull();
    expect(recipe.filters).toBeNull();
    expect(recipe.guestOnly).toBe(false);
    expect(recipe.curated).toBe(false);
    expect(recipe.kidSafe).toBe(false);
    expect(recipe.themeGenres).toEqual(["Comedy"]);
    expect(recipe.themeTags).toEqual([]);
  });

  it("the bands hold the cable-style number ranges and bandOf finds them", () => {
    expect(BAND_NUMBERS.kids).toEqual({ first: 1, last: 33 });
    expect(BAND_NUMBERS.family).toEqual({ first: 34, last: 66 });
    expect(BAND_NUMBERS.teen).toEqual({ first: 67, last: 99 });
    expect(BAND_NUMBERS.general).toEqual({ first: 100, last: 199 });
    expect(BAND_NUMBERS.drama).toEqual({ first: 200, last: 299 });
    expect(BAND_NUMBERS.genre).toEqual({ first: 300, last: 399 });
    expect(BAND_NUMBERS.world).toEqual({ first: 400, last: 499 });
    expect(BAND_NUMBERS.premium).toEqual({ first: 500, last: 599 });
    expect(bandOf(1)).toBe("kids");
    expect(bandOf(33)).toBe("kids");
    expect(bandOf(34)).toBe("family");
    expect(bandOf(66)).toBe("family");
    expect(bandOf(67)).toBe("teen");
    expect(bandOf(99)).toBe("teen");
    expect(bandOf(100)).toBe("general");
    expect(bandOf(599)).toBe("premium");
    expect(bandOf(0)).toBeNull();
    expect(bandOf(600)).toBeNull();
  });
});

describe("LeftoversRecipe", () => {
  it("leftoversAreStrictAboutNumberAndCeiling", () => {
    const left = (number: number, rating: string | null) =>
      createLeftoversRecipe({
        key: "l",
        name: "L",
        personality: "l",
        number,
        maxRating: rating,
      });
    left(33, "PG");
    left(66, "PG");
    left(99, "PG-13");
    left(99, "TV-14");
    left(199, null);
    expect(() => left(250, null)).toThrow(
      new RangeError(
        "The number is outside the Kids, Family, Teen and General bands",
      ),
    );
    const limit = new RangeError(
      "A young band's leftovers need a ceiling within the band's limit",
    );
    expect(() => left(33, null)).toThrow(limit);
    expect(() => left(33, "PG-13")).toThrow(limit);
    expect(() => left(66, "PG-13")).toThrow(limit);
    expect(() => left(99, "R")).toThrow(limit);
    expect(() => left(99, null)).toThrow(limit);
    expect(() => left(33, "bogus")).toThrow(
      new RangeError("The rating ceiling is not on the ladder"),
    );
    expect(() => left(199, "PG")).toThrow(
      new RangeError("Grown-up leftovers have no rating ceiling"),
    );
    expect(() =>
      createLeftoversRecipe({
        key: "Bad Key",
        name: "L",
        personality: "l",
        number: 33,
        maxRating: "PG",
      }),
    ).toThrow(new RangeError("The recipe key is not valid"));
  });
});
