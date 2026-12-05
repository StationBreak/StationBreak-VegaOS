// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { CollectionNames } from "../../../model/types";
import { SERVER } from "../../../testing/catalogFixtures";
import { idOf, movie, snapshot } from "../../../testing/snapshots";
import { evaluatePool } from "../../poolEvaluator";
import { policyOfRecipe } from "../kidStatus";
import { LibraryNames } from "../libraryNames";
import { QUALIFYING_BAR, createRecipe, type Recipe } from "../recipe";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";
import { TMDB_GENRES } from "../tmdbGenres";

// Ported from CatalogGapsTest.kt. Catalog 5 (#786): homes for adult animation, for a sitcom with one extra genre, and a
// lower qualifying bar for the catalog's single lane of a niche theme.

function recipe(key: string): Recipe {
  const found = StarterCatalog.recipe(key);
  if (found === null) throw new Error(`no recipe ${key}`);
  return found;
}

const laughTrack = recipe("laugh-track");
const comedyCounty = recipe("satire-desk");
const cartoons = recipe("cartoons-after-dark");

// The recipes given the lower bar, by name. Membership is a judgement call, recorded in the catalog: each is the starter
// a plain title of a niche genre or form (Horror, Western, War, Soap, Talk, Reality, grown-up Music, Anime, adult
// animation) most directly belongs on. No rule derives the set, and other recipes would fit a similar description;
// changing it is a catalog change (a new version), so this list is pinned.
const NICHE_KEYS = new Set([
  "midnight-projector",
  "dusty-trails",
  "front-lines",
  "matinee-tears",
  "couch-talk",
  "glass-house",
  "backstage-pass",
  "tokyo-after-school",
  "cartoons-after-dark",
  "short-stack", // catalog 26 (#1021)
]);

function poolOf(r: Recipe, items: ReturnType<typeof movie>[]): Set<string> {
  const library = snapshot({ items });
  const names = new CollectionNames(new Map());
  const rules = RecipeResolver.resolve(
    r,
    SERVER,
    0,
    names,
    new LibraryNames(library, names),
  );
  return new Set(
    evaluatePool(rules, library, policyOfRecipe(r)).items.map((i) => i.id),
  );
}

describe("CatalogGaps", () => {
  it("cartoonsAfterDarkTakesAnimationButNotFamily", () => {
    expect(cartoons.sources).toContainEqual(
      expect.objectContaining({ kind: "genre", name: "Animation" }),
    );
    expect(cartoons.filters?.notGenres).toEqual(["Family"]);
    expect(cartoons.filters?.genres).toEqual(["Animation"]);
    // The tags and anchors it had stay.
    expect(cartoons.sources).toContainEqual(
      expect.objectContaining({ kind: "tag", name: "adult animation" }),
    );
    expect(cartoons.sources).toContainEqual(
      expect.objectContaining({ kind: "tag", name: "animated sitcom" }),
    );
    expect(cartoons.theme?.anchors.length).toBeGreaterThan(0);
  });

  it("cartoonsAfterDarkPoolHoldsAnAdultCartoonAndNotAFamilyOne", () => {
    const adult = movie(idOf(1), {
      rating: "TV-MA",
      genres: ["Animation", "Comedy"],
    });
    const family = movie(idOf(2), {
      rating: "PG",
      genres: ["Animation", "Family"],
    });
    const plainPg = movie(idOf(3), {
      rating: "PG",
      genres: ["Animation", "Comedy"],
    });
    const live = movie(idOf(4), { rating: "TV-MA", genres: ["Comedy"] });
    const kept = poolOf(cartoons, [adult, family, plainPg, live]);
    // An adult animated title with no tag and no studio match airs.
    expect(kept.has(adult.item.id)).toBe(true);
    // A PG animated family film does not.
    expect(kept.has(family.item.id)).toBe(false);
    // A PG animated title with no Family genre does (the hold passes PG).
    expect(kept.has(plainPg.item.id)).toBe(true);
    expect(kept.has(live.item.id)).toBe(false);
  });

  it("laughTrackExcludesWhatIsNotASitcomAndComedyCountysTwists", () => {
    const excluded = new Set(laughTrack.filters?.notGenres);
    for (const notASitcom of [
      "Animation",
      "Documentary",
      "Reality",
      "News",
      "Talk",
    ]) {
      expect({ notASitcom, out: excluded.has(notASitcom) }).toEqual({
        notASitcom,
        out: true,
      });
    }
    // Oddly Funny's twist genres stay out of Laugh Track (102), or it would take Oddly Funny's (190) ties.
    const twists = comedyCounty.filters?.genres ?? [];
    expect(twists.length).toBeGreaterThan(0);
    expect(twists.filter((g) => !excluded.has(g))).toEqual([]);
    expect(comedyCounty.sources).toContainEqual(
      expect.objectContaining({ kind: "genre", name: "Comedy" }),
    );
  });

  it("laughTrackTakesASitcomWithAnExtraGenreThatIsNotATwist", () => {
    const excluded = new Set(laughTrack.filters?.notGenres);
    for (const extra of [
      "Drama",
      "Adventure",
      "History",
      "War",
      "War & Politics",
      "Western",
      "Comedy",
      "Family",
      "Romance",
    ]) {
      expect({ extra, out: excluded.has(extra) }).toEqual({
        extra,
        out: false,
      });
    }
    // It is narrower than the 24 genres it excluded before, and every genre it frees is a TMDB genre.
    expect([...excluded].every((g) => TMDB_GENRES.has(g))).toBe(true);
    expect(excluded.size).toBeLessThan(TMDB_GENRES.size - 3);
  });

  it("laughTrackLeavesOutNoGenreThatDoesNothing", () => {
    const excluded = laughTrack.filters?.notGenres ?? [];
    // Every grown-up recipe excludes the kids' genre already, and "TV Movie" is no genre of an episode.
    expect(excluded).not.toContain("Kids");
    expect(excluded).not.toContain("TV Movie");
    expect(excluded.length).toBe(new Set(excluded).size);
  });

  it("anAdultTaggedCartoonWithFamilyIsOffCartoonsAfterDark", () => {
    const tagged = movie(idOf(5), {
      rating: "TV-MA",
      genres: ["Animation", "Family"],
      tags: ["adult animation"],
    });
    // The Family exclusion takes it off, though its tag matches.
    expect(poolOf(cartoons, [tagged]).has(tagged.item.id)).toBe(false);
  });

  it("theNicheRecipesHaveTheLowerBarAndNoOtherRecipeDoes", () => {
    const niche = StarterCatalog.recipes.filter(
      (r) => r.qualifyingBar === "niche",
    );
    expect(new Set(niche.map((r) => r.key))).toEqual(NICHE_KEYS);
    // A kid or opt-in recipe keeps the standard bar.
    expect(niche.filter((r) => r.kidSafe || r.optIn)).toEqual([]);
    const others = StarterCatalog.recipes.filter((r) => !NICHE_KEYS.has(r.key));
    expect(others.every((r) => r.qualifyingBar === "standard")).toBe(true);
  });

  it("theLowerBarIsSixHoursAndFourTitles", () => {
    expect(QUALIFYING_BAR.niche).toEqual({
      usableMs: 6n * 3_600_000n,
      titles: 4,
    });
    expect(QUALIFYING_BAR.standard).toEqual({
      usableMs: 12n * 3_600_000n,
      titles: 6,
    });
  });

  it("aKidRecipeCannotCarryTheLowerBar", () => {
    expect(() =>
      createRecipe({ ...recipe("little-farm"), qualifyingBar: "niche" }),
    ).toThrow(new RangeError("A kid recipe has the standard qualifying bar"));
  });
});
