// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import {
  CollectionNames,
  scheduleItemGroupId,
  type RuleSnapshot,
} from "../../../model/types";
import { SERVER } from "../../../testing/catalogFixtures";
import { Library } from "../../../testing/curationFixtures";
import { evaluatePool } from "../../poolEvaluator";
import { schedulerSettingsFromRules } from "../../schedulerSettingsFromRules";
import {
  Curation,
  createCurationChannel,
  type CurationChannel,
} from "../curation/curation";
import { policyOfRecipe } from "../kidStatus";
import { LibraryNames } from "../libraryNames";
import type { Recipe } from "../recipe";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";

// The curation data the shipped catalog sets as Fire does (catalogs 17 and 19, #1154, #1030): Cartoons After Dark asks for an adult
// signal on a genre entry; Deep Space Drift keeps the riff shows out and The Cheap Seats anchors on them. The curation half is
// tested in `curation/__tests__`; these test the recipes' own data and the two behaviours end to end through the shipped recipes.

const NAMES = new CollectionNames(new Map());
const recipe = (key: string): Recipe => {
  const found = StarterCatalog.recipe(key);
  if (found === null || found === undefined) throw new Error(key);
  return found;
};

describe("the curation data of the shipped recipes", () => {
  it("only Cartoons After Dark asks for an adult signal, and only Deep Space Drift keeps titles out", () => {
    const flagged = StarterCatalog.recipes
      .filter((r) => r.theme?.adultSignalOnGenreEntry === true)
      .map((r) => r.key);
    expect(flagged).toEqual(["cartoons-after-dark"]);
    const keepOut = StarterCatalog.recipes
      .filter((r) => (r.theme?.keepOutTitles ?? []).length > 0)
      .map((r) => r.key);
    expect(keepOut).toEqual(["deep-space-drift"]);
  });

  it("The Cheap Seats anchors on every riff title Deep Space Drift keeps out", () => {
    const out = recipe("deep-space-drift").theme?.keepOutTitles ?? [];
    expect(out.length).toBe(7);
    const anchors = (recipe("the-cheap-seats").theme?.anchors ?? [])
      .filter((a) => a.kind === "title")
      .map((a) => a.match);
    for (const matcher of out) {
      expect({
        kind: matcher.kind,
        folded: matcher.folded,
        anchored: anchors.some(
          (a) => a.kind === matcher.kind && a.folded === matcher.folded,
        ),
      }).toEqual({
        kind: matcher.kind,
        folded: matcher.folded,
        anchored: true,
      });
    }
  });
});

function curationOf(r: Recipe, snap: RuleSnapshot): CurationChannel {
  const rs = RecipeResolver.resolve(
    r,
    SERVER,
    0,
    NAMES,
    new LibraryNames(snap, NAMES),
  );
  const pool = evaluatePool(rs, snap, policyOfRecipe(r)).items;
  return createCurationChannel({
    id: channelId(r.key),
    number: r.number,
    recipe: r,
    kid: false,
    rules: rs,
    settings: schedulerSettingsFromRules(rs),
    pool,
  });
}

const aired = (r: Recipe, library: Library): Set<string> => {
  const snap = library.snapshot();
  const late = Curation.lateOn(snap, curationOf(r, snap), null);
  return new Set(late.items.map(scheduleItemGroupId));
};

describe("Cartoons After Dark (catalog 17)", () => {
  it("airs an adult-rated cartoon and not a kid-rated or unrated one that comes in on the Animation genre alone", () => {
    const l = new Library();
    const adult = l.film({ genres: ["Animation"], rating: "TV-MA" });
    const teen = l.film({ genres: ["Animation"], rating: "TV-14" });
    const kid = l.film({ genres: ["Animation"], rating: "TV-Y7" });
    const pg = l.film({ genres: ["Animation"], rating: "PG" });
    const unrated = l.film({ genres: ["Animation"] });
    const got = aired(recipe("cartoons-after-dark"), l);
    expect(got.has(adult)).toBe(true);
    expect(got.has(teen)).toBe(true);
    expect(got.has(kid)).toBe(false);
    expect(got.has(pg)).toBe(false);
    expect(got.has(unrated)).toBe(false);
  });

  // PG is no adult signal, so only the recipe's own tag route can admit this title (a tag entry is not a genre entry).
  it("a PG cartoon that carries the recipe's own tag still comes in, and the same cartoon without the tag does not", () => {
    const l = new Library();
    const tagged = l.film({
      genres: ["Animation"],
      rating: "PG",
      tags: ["adult animation"],
    });
    const untagged = l.film({ genres: ["Animation"], rating: "PG" });
    const got = aired(recipe("cartoons-after-dark"), l);
    expect(got.has(tagged)).toBe(true);
    expect(got.has(untagged)).toBe(false);
  });
});

describe("Deep Space Drift and The Cheap Seats (catalog 19)", () => {
  it("a riffed series with a space tag is a candidate of The Cheap Seats and never of Deep Space Drift", () => {
    const l = new Library();
    const riffed = l.show(3, {
      genres: ["Science Fiction"],
      tags: ["space"],
      name: "Mystery Science Theater 3000",
      rating: "TV-PG",
    });
    const real = l.show(3, {
      genres: ["Science Fiction"],
      tags: ["space"],
      name: "A Real Space Opera",
      rating: "TV-PG",
    });
    const drift = aired(recipe("deep-space-drift"), l);
    expect(drift.has(real)).toBe(true);
    expect(drift.has(riffed)).toBe(false);
    expect(aired(recipe("the-cheap-seats"), l).has(riffed)).toBe(true);
  });

  it("a riff show with no metadata at all comes in on The Cheap Seats by its title", () => {
    const l = new Library();
    const bare = l.film({ name: "Total Riff Off", rating: "PG-13" });
    const plain = l.film({ name: "An Ordinary Film", rating: "PG-13" });
    const got = aired(recipe("the-cheap-seats"), l);
    expect(got.has(bare)).toBe(true);
    expect(got.has(plain)).toBe(false);
  });
});

describe("Little Spirits (catalog 18)", () => {
  // The bare Anime genre and tag are no longer sources: a family anime comes in by its tag, its collection or a theme studio, and
  // the channel stays anime only, PG, Family band.
  it("airs a PG anime of a theme studio, not a PG film of that studio that is no anime, not a PG-13 anime, and not a plain PG anime", () => {
    const l = new Library();
    const ghibliAnime = l.film({
      genres: ["Anime", "Animation"],
      rating: "PG",
      studios: ["GKIDS"],
    });
    const notAnime = l.film({
      genres: ["Drama"],
      rating: "PG",
      studios: ["GKIDS"],
    });
    const teenAnime = l.film({
      genres: ["Anime", "Animation"],
      rating: "PG-13",
      studios: ["GKIDS"],
    });
    const plainAnime = l.film({
      genres: ["Anime", "Animation"],
      rating: "PG",
    });
    const tagged = l.film({
      genres: ["Anime", "Animation"],
      rating: "PG",
      tags: ["family anime"],
    });
    const got = aired(recipe("little-spirits"), l);
    for (const [name, id, expected] of [
      ["ghibliAnime", ghibliAnime, true],
      ["notAnime", notAnime, false],
      ["teenAnime", teenAnime, false],
      ["plainAnime", plainAnime, false],
      ["tagged", tagged, true],
    ] as const) {
      expect({ name, in: got.has(id) }).toEqual({ name, in: expected });
    }
  });
});
