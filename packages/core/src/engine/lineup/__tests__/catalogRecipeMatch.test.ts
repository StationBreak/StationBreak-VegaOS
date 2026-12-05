// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { idOf, movie, snapshot } from "../../../testing/snapshots";
import { SourceMatcher } from "../../sourceMatcher";
import { StarterCatalog } from "../starterCatalog";

// Ported from CatalogRecipeMatchTest.kt: catalog 7 recipes, through the real SourceMatcher (#1013). Items are invented; only the tag
// strings are real.

function matches(
  key: string,
  o: { genres?: string[]; tags?: string[] } = {},
): boolean {
  const item = movie(idOf(1), { genres: o.genres ?? [], tags: o.tags ?? [] });
  const recipe = StarterCatalog.recipe(key);
  if (recipe === null || recipe === undefined) throw new Error(key);
  return new SourceMatcher(recipe.sources, snapshot({ items: [item] })).matches(
    item,
    null,
  );
}

describe("catalog recipes through the real SourceMatcher", () => {
  // One item per spelling the #994 pack added, each tagged with only that spelling.
  it("anItemTaggedWithEachNewSpellingMatchesItsRecipe", () => {
    const spellings: Record<string, string> = {
      punchline: "stand-up comedy",
      "life-stories": "based on true story",
      "end-times": "post-apocalyptic future",
      "disaster-zone": "natural disaster",
      "order-in-the-court": "lawyer",
      "drive-in-double": "b movie",
    };
    for (const [key, tag] of Object.entries(spellings)) {
      expect({ key, tag, got: matches(key, { tags: [tag] }) }).toEqual({
        key,
        tag,
        got: true,
      });
      expect({ key, got: matches(key, { tags: ["unrelated"] }) }).toEqual({
        key,
        got: false,
      });
    }
  });

  // A pin of the recipe as it stands, so a later edit to Front Lines is a visible choice.
  it("frontLinesIsPinnedToItsGenreAndTags", () => {
    const sources = StarterCatalog.recipe("front-lines")?.sources ?? [];
    expect(sources.map((s) => [s.kind, "name" in s ? s.name : null])).toEqual([
      ["genre", "War"],
      ["tag", "war"],
      ["tag", "world war"],
      ["tag", "military"],
    ]);
    expect(matches("front-lines", { genres: ["War"] })).toBe(true);
    expect(matches("front-lines", { genres: ["War & Politics"] })).toBe(false);
  });
});
