// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { autoSeed, isValidRecipeKey } from "../../primitives/seeds";

// Ported from AutoSeedRecipeKeyTest.kt. The key of a `recipe` seed (docs/rules-format.md, "How seeds are made"): 1 to
// 64 characters of a-z, 0-9 and `-`. Kotlin's `AutoSeed.derive` throws `IllegalArgumentException` for a key it rejects;
// the TypeScript `autoSeed` returns `null` there, so a rejected key is a null seed.

const server = "11111111111111111111111111111111";

function derive(key: string): bigint | null {
  return autoSeed(server, "recipe", key);
}

describe("AutoSeedRecipeKey", () => {
  it("theWireNameIsRecipe", () => {
    // The kind is named by its wire name: an unknown name is no seed, and `recipe` is one.
    expect(autoSeed(server, "recipe", "a")).not.toBeNull();
    expect(autoSeed(server, "Recipe", "a")).toBeNull();
  });

  it("aLowerCaseHyphenatedKeyIsAccepted", () => {
    for (const key of ["rubber-suit-theatre", "a", "0-9", "a".repeat(64)]) {
      expect(derive(key)).not.toBeNull();
    }
  });

  it("theSeedDependsOnTheKey", () => {
    expect(derive("little-farm")).toBe(derive("little-farm"));
    expect(derive("little-farm")).not.toBe(derive("odds-and-ends"));
  });

  it("anInvalidKeyIsRejected", () => {
    for (const key of [
      "",
      "Rubber",
      "a b",
      "é",
      "a_b",
      "a/b",
      "a\n",
      "a".repeat(65),
    ]) {
      expect([`key <${key}>`, derive(key)]).toEqual([`key <${key}>`, null]);
    }
  });

  it("theKeyCheckAgreesWithDerive", () => {
    for (const key of ["a", "0-9", "a".repeat(64)]) {
      expect(isValidRecipeKey(key)).toBe(true);
    }
    for (const key of ["", "Rubber", "a b", "é", "a_b", "a".repeat(65)]) {
      expect(isValidRecipeKey(key)).toBe(false);
    }
  });
});
