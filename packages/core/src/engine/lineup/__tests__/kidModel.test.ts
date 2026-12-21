// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import { rules, sourceGenre } from "../../../testing/curationFixtures";
import { Ceilings, KIDS_MAX_RATING } from "../channelDays";
import { isKidChannel, isKidRecipe, policyOfRecipe } from "../kidStatus";
import {
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  starterSource,
  type LineupChannel,
} from "../lineup";
import { withinLimit } from "../../../rules/rating";
import { BAND_NUMBERS } from "../recipe";
import { StarterCatalog } from "../starterCatalog";
import {
  POOL_EXPLICIT_ONLY,
  POOL_GROWN_UP,
  POOL_KIDS_ONLY,
} from "../../poolPolicy";
import { AFTER_HOURS_KEY } from "../../../rules/adultMark";

// The kid model of kidStatus.ts ("The kid model", #223): how the five predicates relate, over the shipped catalog. A change
// to one that breaks another fails here, not in a review.

const someRules = rules([sourceGenre("drama")]);

const starterChannel = (key: string, number: number): LineupChannel =>
  createLineupChannel({
    id: LineupIds.starter(key),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: starterSource({ recipeKey: key, edited: false, rules: someRules }),
    onSinceMs: 5n,
  });

describe("the kid model", () => {
  const family = StarterCatalog.KIDS_KEYS_NOW_FAMILY;
  const ever = StarterCatalog.EVER_KID_SAFE_KEYS;

  it("kidSafe is exactly the Kids band, and its ceiling is PG or lower", () => {
    for (const recipe of StarterCatalog.recipes) {
      expect({ key: recipe.key, kidSafe: recipe.kidSafe }).toEqual({
        key: recipe.key,
        kidSafe: recipe.band === "kids",
      });
      if (recipe.kidSafe) {
        expect(withinLimit(recipe.maxRating, "PG")).toBe(true);
      }
    }
  });

  it("a kid recipe is a kid-safe one or an ever-kid-safe key that did not move to Family", () => {
    for (const recipe of StarterCatalog.recipes) {
      const expected =
        recipe.kidSafe || (ever.has(recipe.key) && !family.has(recipe.key));
      expect({ key: recipe.key, kid: isKidRecipe(recipe) }).toEqual({
        key: recipe.key,
        kid: expected,
      });
      // After Hours is the one grown-up recipe with its own policy (#1078).
      expect(policyOfRecipe(recipe)).toBe(
        isKidRecipe(recipe)
          ? POOL_KIDS_ONLY
          : recipe.key === AFTER_HOURS_KEY
            ? POOL_EXPLICIT_ONLY
            : POOL_GROWN_UP,
      );
    }
  });

  it("every Kids-band recipe's key is ever-kid-safe, and the Family keys are ever-kid-safe but not kid recipes", () => {
    for (const recipe of StarterCatalog.recipes.filter((r) => r.kidSafe)) {
      expect(ever.has(recipe.key)).toBe(true);
    }
    for (const key of family) {
      expect(ever.has(key)).toBe(true);
      const recipe = StarterCatalog.recipe(key);
      if (recipe !== null) expect(isKidRecipe(recipe)).toBe(false);
    }
  });

  it("a channel is a kid channel by its Kids-band number or by a kid key, whatever its number", () => {
    for (const recipe of StarterCatalog.recipes) {
      const here = starterChannel(recipe.key, recipe.number);
      expect({ key: recipe.key, kid: isKidChannel(here) }).toEqual({
        key: recipe.key,
        kid: isKidRecipe(recipe),
      });
    }
    // By number alone: a custom channel in 1 to 33; by key alone: a kid key far outside the band.
    const { first, last } = BAND_NUMBERS.kids;
    for (const n of [first, last]) {
      expect(isKidChannel(custom(n))).toBe(true);
    }
    expect(isKidChannel(custom(last + 1))).toBe(false);
    for (const key of ["lights-out", "tall-tales-club", "tiny-chefs"]) {
      expect(isKidChannel(starterChannel(key, 650))).toBe(true);
    }
    // The kids leftovers channel is kid by key.
    const odds = createLineupChannel({
      id: LineupIds.leftovers("kids-odds-and-ends"),
      defaultNumber: null,
      numberOverride: null,
      nameOverride: null,
      state: "shelf",
      source: leftoversSource({
        recipeKey: "kids-odds-and-ends",
        maxRating: "PG",
      }),
      onSinceMs: 5n,
    });
    expect(isKidChannel(odds)).toBe(true);
  });

  it("every ever-kid-safe key's channel is held to PG at any number", () => {
    const ceilings = new Ceilings(StarterCatalog);
    for (const key of ever) {
      const ceiling = ceilings.of(starterChannel(key, 650));
      expect({ key, ok: withinLimit(ceiling, KIDS_MAX_RATING) }).toEqual({
        key,
        ok: true,
      });
    }
  });

  it("every shipped kid channel, at its catalog number, is held to PG", () => {
    const ceilings = new Ceilings(StarterCatalog);
    const kidChannels = StarterCatalog.recipes
      .map((r) => starterChannel(r.key, r.number))
      .filter(isKidChannel);
    expect(kidChannels.length).toBeGreaterThan(0);
    for (const channel of kidChannels) {
      expect({
        id: channel.id.value,
        ok: withinLimit(ceilings.of(channel), KIDS_MAX_RATING),
      }).toEqual({ id: channel.id.value, ok: true });
    }
  });
});

function custom(number: number): LineupChannel {
  return createLineupChannel({
    id: channelId(`custom:c${number}`),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: customSource(someRules),
    onSinceMs: 5n,
  });
}
