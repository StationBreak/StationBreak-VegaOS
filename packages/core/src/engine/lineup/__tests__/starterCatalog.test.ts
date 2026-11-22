// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { foldNameAscii } from "../../../model/nameFold";
import { isValidRecipeKey } from "../../../primitives/seeds";
import { ratingRank } from "../../../rules/rating";
import { LineupLimits } from "../../../model/lineupLimits";
import { RULES_LIMITS } from "../../../rules/vocabulary";
import { CATALOG_V2_RECIPES } from "../../../testing/catalogV2Recipes";
import {
  NO_LIBRARY,
  NO_NAMES,
  SERVER,
  TEST_LEFTOVERS,
  testCatalog,
} from "../../../testing/catalogFixtures";
import { BANDS, BAND_NUMBERS, type StarterCatalogView } from "../recipe";
import { CATALOG_V3_RECIPES } from "../catalogV3Recipes";
import { LineupDefaults } from "../lineupDefaults";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";

// Ported from StarterCatalogTest.kt. Already in recipe.test.ts (they only build a Recipe or a LeftoversRecipe):
// aRecipeNeedsAValidKeyANumberInItsBandAndAPortableSource, aRecipeIsKidSafeExactlyWhenItHasACeiling,
// aKidRecipeCeilingIsOnTheLadderAndNoHigherThanPg, aNonPortableExclusionIsRejected and
// leftoversAreStrictAboutNumberAndCeiling; lineupDefaultsAreTheDecidedValues is in lineupLeaves.test.ts.

const YOUNG: ReadonlySet<string> = new Set(["kids", "family", "teen"]);

const recipes = StarterCatalog.recipes;
const leftovers = StarterCatalog.leftovers;

const DENY_LIST = [
  "ABC",
  "NBC",
  "CBS",
  "FOX",
  "HBO",
  "BBC",
  "Disney",
  "Nickelodeon",
  "Cartoon Network",
  "Cinemax",
  "Showtime",
  "Starz",
  "PBS",
  "AMC",
  "TCM",
  "Syfy",
  "MTV",
  "Discovery",
  "Treehouse",
];

function isNotBlank(text: string): boolean {
  return /\S/.test(text);
}

function allKeys(): string[] {
  return [...recipes.map((r) => r.key), ...leftovers.map((l) => l.key)];
}

function allNumbers(): number[] {
  return [...recipes.map((r) => r.number), ...leftovers.map((l) => l.number)];
}

describe("StarterCatalog", () => {
  // The lineup file is sized for MAX_CATALOG_STARTERS starters and KEEPER_COPIES previous copies (ADR-0023): a later
  // catalog that outgrows the bound would break the file bound silently, so it fails here instead.
  it("theCatalogFitsTheLineupFilesBound", () => {
    expect(recipes.length).toBeLessThanOrEqual(
      RecipeResolver.MAX_CATALOG_STARTERS,
    );
  });

  // The per-copy budget is where it was before the keepers got their own bound: MAX_CATALOG_STARTERS went from 120 to 110
  // as KEEPER_COPIES went from 50 to 60, so (1 MiB / 2) / (110 + 60) is still 3,084 bytes. Moving either number moves
  // what every stored starter's rules may take.
  it("thePerCopyBudgetIsStill3084Bytes", () => {
    expect(RecipeResolver.MAX_CATALOG_STARTERS).toBe(110);
    expect(LineupDefaults.KEEPER_COPIES).toBe(60);
    expect(RecipeResolver.STARTER_RULES_BUDGET_BYTES).toBe(3_084);
    const copies =
      RecipeResolver.MAX_CATALOG_STARTERS + LineupDefaults.KEEPER_COPIES;
    expect(RecipeResolver.STARTER_RULES_BUDGET_BYTES).toBe(
      Math.floor(Math.floor(LineupLimits.MAX_FILE_BYTES / 2) / copies),
    );
  });

  it("theCatalogHasSeventyToAHundredRecipes", () => {
    expect(recipes.length).toBeGreaterThanOrEqual(70);
    expect(recipes.length).toBeLessThanOrEqual(110);
    expect(StarterCatalog.VERSION).toBe(11);
    expect(StarterCatalog.version).toBe(11);
    // The CATALOG_V3_RECIPES list is the live one (catalog 5 edits it).
    expect(recipes).toEqual(CATALOG_V3_RECIPES);
  });

  it("keysAndNumbersAreUniqueAcrossRecipesAndLeftovers", () => {
    expect(new Set(allKeys()).size).toBe(allKeys().length);
    expect(new Set(allNumbers()).size).toBe(allNumbers().length);
  });

  it("noShippedKeyOrNumberIsRetired", () => {
    expect(allKeys().some((k) => StarterCatalog.retiredKeys.has(k))).toBe(
      false,
    );
    expect(allNumbers().some((n) => StarterCatalog.retiredNumbers.has(n))).toBe(
      false,
    );
  });

  it("namesAreUniqueIgnoringCase", () => {
    const names = [
      ...recipes.map((r) => r.name),
      ...leftovers.map((l) => l.name),
    ];
    const folded = names.map(foldNameAscii);
    expect(new Set(folded).size).toBe(folded.length);
  });

  it("everyNameAndPersonalityIsWritten", () => {
    expect(
      [...recipes.map((r) => r.name), ...leftovers.map((l) => l.name)].every(
        isNotBlank,
      ),
    ).toBe(true);
    expect(
      [
        ...recipes.map((r) => r.personality),
        ...leftovers.map((l) => l.personality),
      ].every(isNotBlank),
    ).toBe(true);
  });

  it("everyBandKeepsAtLeastHalfItsNumbersFree", () => {
    const used = allNumbers();
    for (const band of BANDS) {
      const range = BAND_NUMBERS[band];
      const count = range.last - range.first + 1;
      const inBand = used.filter(
        (n) => n >= range.first && n <= range.last,
      ).length;
      expect({ band, ok: inBand * 2 <= count, inBand, count }).toEqual({
        band,
        ok: true,
        inBand,
        count,
      });
    }
  });

  it("everyBandHasRecipes", () => {
    for (const band of BANDS) {
      expect({ band, any: recipes.some((r) => r.band === band) }).toEqual({
        band,
        any: true,
      });
    }
  });

  it("kidRecipesCarryACeilingNoHigherThanPg", () => {
    const pg = ratingRank("PG");
    expect(pg).not.toBeNull();
    const kids = recipes.filter((r) => r.kidSafe);
    expect(kids.length).toBeGreaterThan(0);
    // A kids-only recipe is in the Kids band (Tiny Chefs, kept outside it until #996, is cut).
    expect(kids.every((x) => x.band === "kids")).toBe(true);
    for (const r of kids) {
      const rank = ratingRank(r.maxRating);
      expect({ key: r.key, valid: rank !== null }).toEqual({
        key: r.key,
        valid: true,
      });
      expect({
        key: r.key,
        atMostPg: (rank as number) <= (pg as number),
      }).toEqual({ key: r.key, atMostPg: true });
    }
  });

  it("grownUpRecipesCarryNoCeiling", () => {
    for (const r of recipes.filter((x) => !YOUNG.has(x.band))) {
      expect(r.kidSafe).toBe(false);
      expect({ key: r.key, maxRating: r.maxRating }).toEqual({
        key: r.key,
        maxRating: null,
      });
    }
  });

  // The young bands (#1002, ADR-0028): Kids 1 to 33 and Family 34 to 66 are capped at PG, Teen 67 to 99 at TV-14.
  it("theYoungBandsAreAgeOrderedAndCapped", () => {
    expect(BAND_NUMBERS.kids).toEqual({ first: 1, last: 33 });
    expect(BAND_NUMBERS.family).toEqual({ first: 34, last: 66 });
    expect(BAND_NUMBERS.teen).toEqual({ first: 67, last: 99 });
    expect(BAND_NUMBERS.general).toEqual({ first: 100, last: 199 });
    for (const r of recipes.filter((x) => x.band === "family" && !x.kidSafe)) {
      expect({ key: r.key, maxRating: r.maxRating }).toEqual({
        key: r.key,
        maxRating: "PG",
      });
    }
    for (const r of recipes.filter((x) => x.band === "teen" && !x.kidSafe)) {
      expect({ key: r.key, maxRating: r.maxRating }).toEqual({
        key: r.key,
        maxRating: "TV-14",
      });
    }
    expect(new Set(leftovers.map((l) => l.number))).toEqual(
      new Set([33, 66, 99, 199]),
    );
    expect(
      [...leftovers]
        .sort((a, b) => a.number - b.number)
        .map((l) => l.maxRating),
    ).toEqual(["PG", "PG", "TV-14", null]);
    const newFamily = recipes
      .filter(
        (x) =>
          x.band === "family" && !StarterCatalog.EVER_KID_SAFE_KEYS.has(x.key),
      )
      .map((x) => x.key);
    expect(new Set(newFamily)).toEqual(
      new Set([
        "big-screen-toons",
        "popcorn-matinee",
        "starship-sunday",
        "prime-time-pals",
      ]),
    );
    // Paper Lantern (54) is dropped (#1002).
    expect(recipes.some((x) => x.number === 54)).toBe(false);
  });

  it("everyRecipeResolvesWithinTheRulesListLimits", () => {
    for (const r of recipes) {
      expect({
        key: r.key,
        ok: r.exclusions.length <= RULES_LIMITS.MAX_LIST_ENTRIES,
      }).toEqual({ key: r.key, ok: true });
      // Building the rules checks the limits again, collection hints included.
      expect(() =>
        RecipeResolver.resolve(r, SERVER, 0, NO_NAMES, NO_LIBRARY),
      ).not.toThrow();
    }
  });

  it("afterHoursIsTheOnlyOptInRecipe", () => {
    const optIn = recipes.filter((r) => r.optIn);
    expect(optIn.map((r) => r.key)).toEqual(["after-hours"]);
    expect(optIn[0].band).toBe("premium");
  });

  it("theLeftoversChannelsAreWhereTheyShouldBe", () => {
    const kids = leftovers.filter((l) => l.key === "kids-odds-and-ends");
    const grownUps = leftovers.filter((l) => l.key === "odds-and-ends");
    expect(kids).toHaveLength(1);
    expect(grownUps).toHaveLength(1);
    expect(leftovers).toHaveLength(4);
    expect(kids[0].number).toBe(33);
    expect(kids[0].maxRating).toBe("PG");
    expect(grownUps[0].number).toBe(199);
    expect(grownUps[0].maxRating).toBeNull();
  });

  it("noNameContainsARealNetworkName", () => {
    const names = [
      ...recipes.map((r) => r.name),
      ...leftovers.map((l) => l.name),
    ];
    for (const name of names) {
      for (const bad of DENY_LIST) {
        expect({
          name,
          bad,
          contains: foldNameAscii(name).includes(foldNameAscii(bad)),
        }).toEqual({ name, bad, contains: false });
      }
    }
  });

  it("everySourceIsPortableAndEveryKeyIsAValidRecipeKey", () => {
    for (const r of recipes) {
      expect({ key: r.key, valid: isValidRecipeKey(r.key) }).toEqual({
        key: r.key,
        valid: true,
      });
      expect(r.sources.length).toBeGreaterThan(0);
      const all = [...r.sources, ...r.exclusions];
      expect(
        all.every(
          (s) =>
            s.kind === "genre" || s.kind === "tag" || s.kind === "yearRange",
        ),
      ).toBe(true);
    }
    for (const l of leftovers) {
      expect({ key: l.key, valid: isValidRecipeKey(l.key) }).toEqual({
        key: l.key,
        valid: true,
      });
    }
  });

  it("recipeLooksUpByKey", () => {
    expect(StarterCatalog.recipe("after-hours")?.key).toBe("after-hours");
    expect(StarterCatalog.recipe("no-such-recipe")).toBeNull();
  });

  // The planner selects by identity only over themed recipes: a mixed catalog that selects fails here.
  it("aCatalogThatSelectsByIdentityIsThemedThroughout", () => {
    const shipped: StarterCatalogView = StarterCatalog;
    expect(shipped.selectsByIdentity).toBe(
      shipped.version >= StarterCatalog.SELECTS_BY_IDENTITY_FROM,
    );
    if (shipped.selectsByIdentity) {
      expect(shipped.recipes.every((r) => r.theme !== null)).toBe(true);
    }
    expect(shipped.selectsByIdentity).toBe(true);
    const themed = CATALOG_V3_RECIPES[0];
    // Catalog 2's recipes are plain (not themed).
    const plain = CATALOG_V2_RECIPES.find((r) => r.key !== themed.key);
    expect(plain).toBeDefined();
    expect(() =>
      testCatalog([themed, plain!], { selectsByIdentity: true }),
    ).toThrow(new RangeError("A selecting catalog is themed throughout"));
    expect(TEST_LEFTOVERS).toHaveLength(2);
  });

  it("theCatalogIsAStarterCatalogView", () => {
    const view: StarterCatalogView = StarterCatalog;
    expect(view.recipes).toEqual(recipes);
    expect(view.leftovers).toEqual(leftovers);
  });

  it("noRecipeListsTwoSourcesThatDifferOnlyByCase", () => {
    for (const r of recipes) {
      for (const kind of ["genre", "tag"] as const) {
        const names = [...r.sources, ...r.exclusions].flatMap((s) =>
          s.kind === kind ? [s.name] : [],
        );
        const folded = names.map(foldNameAscii);
        expect({
          key: r.key,
          names,
          distinct: new Set(folded).size === folded.length,
        }).toEqual({ key: r.key, names, distinct: true });
      }
    }
  });
});
