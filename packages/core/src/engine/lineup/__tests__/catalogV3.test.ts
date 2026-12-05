// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { POOL_OPEN } from "../../poolPolicy";
import { isDeepStrictEqual } from "node:util";
import type {
  CanonicalId,
  RuleCollection,
  RuleItem,
} from "../../../model/types";
import { CollectionNames } from "../../../model/types";
import { evaluatePool } from "../../poolEvaluator";
import { SERVER } from "../../../testing/catalogFixtures";
import {
  collection,
  idOf,
  movie,
  rules,
  snapshot,
} from "../../../testing/snapshots";
import { fnv1a64 } from "../../../primitives/fnv1a64";
import { KIDS_GENRES } from "../../kidHold";
import { NO_EXTRAS, type Source } from "../../../rules/types";
import { CATALOG_V2_RECIPES } from "../../../testing/catalogV2Recipes";
import { CATALOG_MANIFEST_V2 } from "../../../testing/catalogManifestV2";
import { CATALOG_V3_RECIPES } from "../catalogV3Recipes";
import { policyOfRecipe } from "../kidStatus";
import { LibraryNames } from "../libraryNames";
import { RecipeResolver } from "../recipeResolver";
import {
  NUMBERS_WAIVED_AT_12,
  NUMBERS_WAIVED_AT_13,
  NUMBERS_WAIVED_AT_8,
} from "../../../testing/catalogManifest";
import { StarterCatalog } from "../starterCatalog";
import { bandOf, type Recipe } from "../recipe";
import { exactMatcher, type NameMatcher } from "../theme";
import { TMDB_GENRES } from "../tmdbGenres";

// Ported from CatalogV3Test.kt, every test.

const v3: readonly Recipe[] = CATALOG_V3_RECIPES;

// Catalog 2's recipes, which catalog 3 replaced.
const v2: readonly Recipe[] = CATALOG_V2_RECIPES;
const animeOnlyKeys = new Set([
  "level-up",
  "little-spirits",
  "tokyo-after-school",
  "giant-robot-hour",
  "power-level",
  "cherry-blossom-hour",
]);

const HEX = 16;

// Catalog 8 (#1002): the new young channels and the genre spellings the issue names, per recipe.
const NEW_YOUNG_AT_8: ReadonlySet<string> = new Set([
  "big-screen-toons",
  "popcorn-matinee",
  "starship-sunday",
  "prime-time-pals",
  "homeroom",
  "mask-and-mantle",
  "level-up",
  "popcorn-epic",
  "nervous-laughter",
]);
// Catalog 21 to 31 (#1019, #1020, #1018, #1017, #1022, #1021, #1023, #1024, #1025, #1026, #1186): Couch Premiere, Banners &
// Battlements, Ink & Paint, Wrong Side, Smoke-Filled Room, Short Stack, Out & About, Festival Circuit, Wild Hours, Fjord & Fog,
// Fireside.
const NEW_SINCE_2: ReadonlySet<string> = new Set([
  ...NEW_YOUNG_AT_8,
  "couch-premiere",
  "banners-and-battlements",
  "ink-and-paint",
  "wrong-side",
  "smoke-filled-room",
  "short-stack",
  "out-and-about",
  "festival-circuit",
  "wild-hours",
  "fjord-and-fog",
  "fireside",
]);

// Catalog 31 (#1186): Snowglobe's label goes from G to the Tots cap it always aired at. Fireside is new and plain (as Spooky
// Sleepover is): a PG title with the Kids genre is Family tier and belongs on it.
const CEILINGS_CHANGED_AT_31: ReadonlyMap<string, string> = new Map([
  ["snowglobe", "TV-Y7"],
]);
const PLAIN_NEW_AT_31: ReadonlySet<string> = new Set(["fireside"]);

// Catalog 26 (#1021), 28 (#1024): `Short` and `Indie` are IMDb / TVDb genres, not TMDB ones; only Short Stack and Festival Circuit
// read them.
const EXEMPT_AT_8: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["starship-sunday", new Set(["Sci-Fi"])],
  ["popcorn-epic", new Set(["Sci-Fi"])],
  ["short-stack", new Set(["Short"])],
  ["festival-circuit", new Set(["Indie"])],
]);

// Catalog 7 (#994, #997, #998, #1000): TVDb / OMDb spellings, allowed per recipe and nowhere else.
const EXEMPT_AT_7: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["starport", new Set(["Sci-Fi"])],
  ["one-season-only", new Set(["Mini-Series"])],
  ["life-stories", new Set(["Biography"])],
  ["game-night", new Set(["Game Show"])],
  ["couch-talk", new Set(["Talk Show"])],
  ["sideline", new Set(["Sport"])],
  ["open-road", new Set(["Travel"])],
  ["simmer", new Set(["Food"])],
  ["fixer-hour", new Set(["Home and Garden"])],
  ["curtain-call", new Set(["Musical"])],
  ["noir-nights", new Set(["Film-Noir"])],
  ["kung-fu-theater", new Set(["Martial Arts"])],
]);

// Catalog 6 (#591): Small Sleuths' ceiling drops from PG to TV-Y7 (still kid-safe), and Little Farm takes the preschool
// genres. The guards of catalog 3 against catalog 2 allow exactly these.
const CEILINGS_LOWERED_AT_6: ReadonlyMap<string, string> = new Map([
  ["small-sleuths", "TV-Y7"],
]);
const GENRES_GAINED_AT_6: ReadonlyMap<string, readonly Source[]> = new Map([
  [
    "little-farm",
    [
      { kind: "genre", name: "Preschool", extras: NO_EXTRAS },
      { kind: "genre", name: "Pre-school", extras: NO_EXTRAS },
    ],
  ],
]);

const EXEMPT_AT_6: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["little-farm", new Set(["Preschool", "Pre-school"])],
]);

// Not a TMDB genre: anime. The preschool shelf scrapers file under their own genre; only Little Farm reads it (EXEMPT_AT_6, #591).
const SCRAPER_GENRES: ReadonlySet<string> = new Set(["Anime"]);

function ceilingChangedSince2(key: string): string | undefined {
  return CEILINGS_LOWERED_AT_6.get(key) ?? CEILINGS_CHANGED_AT_31.get(key);
}

function recipe(key: string): Recipe {
  const found = v3.find((r) => r.key === key);
  if (found === undefined) throw new Error(`no recipe ${key}`);
  return found;
}

function genre(name: string): Source {
  return { kind: "genre", name, extras: NO_EXTRAS };
}

function tag(name: string): Source {
  return { kind: "tag", name, extras: NO_EXTRAS };
}

function hasEqual<T>(list: readonly T[], value: T): boolean {
  return list.some((x) => isDeepStrictEqual(x, value));
}

function themeOf(r: Recipe): NonNullable<Recipe["theme"]> {
  if (r.theme === null) throw new Error(`${r.key} has no theme`);
  return r.theme;
}

// A neutral library: for every collection or title anchor, a matching collection or title that holds three films. Only
// the anchors can reach them. The R film is above every kid ceiling, so it proves the ceiling still applies. The G
// drama is inside the ceiling but not made for kids, so it proves the made-for-kids gate still applies. The TV-Y film
// passes both, and being kept proves the anchor reaches the pool.
function assertAnchorsPassTheKidHold(r: Recipe): void {
  const anchors = themeOf(r).anchors.filter((a) => a.kind !== "studio");
  if (anchors.length === 0) return;
  const items: RuleItem[] = [];
  const collections: RuleCollection[] = [];
  const collectionNames = new Map<CanonicalId, string>();
  const grownUp = new Set<CanonicalId>();
  const kids = new Set<CanonicalId>();
  anchors.forEach((anchor, i) => {
    const name = anchor.match.folded;
    const adult = movie(idOf(0x100 + 3 * i), {
      rating: "R",
      genres: ["Drama"],
    });
    const plain = movie(idOf(0x102 + 3 * i), {
      rating: "G",
      genres: ["Drama"],
    });
    const kid = movie(idOf(0x101 + 3 * i), {
      rating: "TV-Y",
      genres: ["Kids"],
    });
    grownUp.add(adult.item.id);
    grownUp.add(plain.item.id);
    kids.add(kid.item.id);
    if (anchor.kind === "collection") {
      const id = idOf(0x1000 + i);
      collections.push(
        collection(id, { movies: [adult.item.id, kid.item.id, plain.item.id] }),
      );
      collectionNames.set(id, name);
      items.push(adult, kid, plain);
    } else {
      items.push({ ...adult, name }, { ...kid, name }, { ...plain, name });
    }
  });
  const names = new CollectionNames(collectionNames);
  const library = snapshot({ items, collections });
  const rules = RecipeResolver.resolve(
    r,
    SERVER,
    0,
    names,
    new LibraryNames(library, names),
  );
  const pool = evaluatePool(rules, library, policyOfRecipe(r));
  const kept = new Set(pool.items.map((item) => item.id));
  // The kid films are kept and the grown-up ones held out.
  expect({ key: r.key, kept }).toEqual({ key: r.key, kept: kids });
  expect({
    key: r.key,
    leaked: [...kept].filter((id) => grownUp.has(id)),
  }).toEqual({ key: r.key, leaked: [] });
}

function kindLetter(kind: "collection" | "title" | "studio"): string {
  switch (kind) {
    case "collection":
      return "C";
    case "title":
      return "T";
    case "studio":
      return "S";
  }
}

function matcherLetter(match: NameMatcher): string {
  switch (match.kind) {
    case "exact":
      return "E";
    case "prefix":
      return "P";
    case "contains":
      return "C";
    case "word":
      return "W";
  }
}

function digestOf(matchers: readonly NameMatcher[]): string {
  const bytes = new TextEncoder().encode(
    matchers.map((m) => m.folded).join("\n"),
  );
  return fnv1a64(bytes).toString(HEX).padStart(HEX, "0");
}

// Count, then a kind letter and a matcher letter for each anchor in order, then a digest of the folded names.
function anchorPin(r: Recipe): string {
  const anchors = themeOf(r).anchors;
  const shape = anchors
    .map((a) => `${kindLetter(a.kind)}${matcherLetter(a.match)}`)
    .join(" ");
  return `${anchors.length} ${shape} ${digestOf(anchors.map((a) => a.match))}`;
}

function studioPin(r: Recipe): string {
  const studios = themeOf(r).themeStudios;
  return `${studios.length} ${studios.map(matcherLetter).join(" ")} ${digestOf(studios)}`;
}

const ANCHOR_PINS: ReadonlyMap<string, string> = new Map([
  ["sing-along-station", "2 CE CE 5712baf4006b764f"],
  ["once-upon", "7 CC CC CC CC CC CC CC ce8080ee78ee0447"],
  ["saturday-morning", "7 TC TC TC TC TC TC SC fe91ece31251f408"],
  ["backyard-fort", "5 CE CC CC CC CC 7cd2fff98c7f6103"],
  ["critter-channel", "1 CE 152202ed9091902b"],
  ["rainy-day-matinee", "6 CE CC CC CC CC CC fa7c3dbe02ed0065"],
  ["little-spirits", "2 CC CC 7c01b9491d7d3f37"],
  ["snowglobe", "1 CE 706901514473f67b"],
  ["giggle-garage", "5 CC CC TC TC TC b74581ee91f458c0"],
  ["small-sleuths", "2 CC TC 2d3ecea5830e4066"],
  ["spooky-sleepover", "1 CE 7b1838992abd5610"],
  ["spoof-central", "5 CC CC CC CC CC f325453ba896fe0a"],
  ["date-night", "2 CC CC 8f09b42cbbc4db14"],
  ["open-road", "1 CC 09b461b2dbd25c67"],
  ["always-december", "5 CE CC CC CC CC 605e02b71d9c239c"],
  ["curtain-call", "1 CE a41c6eb35250d6de"],
  ["silver-screen", "6 CC CC CC CC CC CC b025a07232a56b96"],
  ["dead-drop", "5 CC CC CC CC TE a114d47061f79bd7"],
  ["big-rumble", "9 CC CC CC CC CC CC CC CP CC f7fdf2e3b2ad23d0"],
  ["kung-fu-theater", "2 CC CC 6c0aaecbbc916f29"],
  ["front-lines", "2 TP CC 29280815f17c088f"],
  ["dusty-trails", "1 CE 97cedc9dfae2eaf2"],
  ["noir-nights", "2 CC CC d631cf2e8ca00baf"],
  ["starport", "5 CC CC CC CP TP 5e4078882166f323"],
  ["rubber-suit-theatre", "4 CC CC CC CE 8ed8ce1f6c89cdca"],
  ["midnight-projector", "4 CC CC CC CC 6602327b8627efac"],
  ["the-cheap-seats", "9 CE TC TP TC TC TC TC TC SC e0a8deee6c0b9797"],
  ["cape-and-cowl", "7 CC CC CC CC CC CC TC 2bec43d69e5fcdb7"],
  ["jack-o-lantern-lounge", "6 CC CE CC CC CC CC 8e7e7ba4b5043d38"],
  ["paradox", "1 CC 2724622aac041bd0"],
  ["deep-space-drift", "5 TC TC TC TC CC a677c7cd1de3d7f8"],
  ["creature-feature", "3 CC CC CC f86cab0b20215ddd"],
  ["giant-robot-hour", "4 TC TC TC TC 7011d495573fbd6b"],
  ["tea-time", "1 CE 939e2a7ac2fed760"],
  ["cartoons-after-dark", "4 SC SC CC CC 9c2b04cc7e35d92f"],
  ["ink-and-paint", "4 SE SE SP SP 2310f98379951cdf"],
]);

const STUDIO_PINS: ReadonlyMap<string, string> = new Map([
  ["kung-fu-theater", "8 C C C C C C C C 1dab6d9025dc0aa9"],
  ["rubber-suit-theatre", "3 W C C f6f880740abb9213"],
  ["tea-time", "11 P W C P W P C C C C C db89332bceb39108"],
  // Catalog 7 (#999): the World recipes rebuilt on studios; Whodunit Isles shares Tea Time's set.
  ["whodunit-isles", "11 P W C P W P C C C C C db89332bceb39108"],
  ["continental-drift", "6 C C C C C C 937d0d34622f188f"],
  ["seoul-sundays", "5 W W W W W 789ba92813c20086"],
  ["masala-hour", "3 C C C 9c382452ff7eb8ee"],
  ["telenovela-tonight", "4 C C C C 95e97009de92c3a6"],
  ["cartoons-after-dark", "5 C C E E P 56928bf9033f4b0f"],
  // Catalog 18 (#1031): Little Spirits gains its three theme studios; catalog 20 (#1033): Prestige takes the networks.
  ["little-spirits", "3 C C C de3ccc88dd63debb"],
  // Catalog 30 (#1026): the short names are exact so `TV 2` does not take a look-alike.
  ["fjord-and-fog", "5 E E E P E 3b531d7ebb5b24f8"],
  ["prestige", "10 C E E E E E P E E P 799fbba7c8955258"],
]);

describe("CatalogV3", () => {
  // An opt-in recipe's sources are exempt (as exclusions are, Resolution 7): what it holds back from the leftovers
  // must be broad, and scrapers disagree on the spelling, so it keeps every non-TMDB genre catalog 2 gave it. Its
  // filters are not exempt.
  it("everyGenreIsATmdbGenreOrAnime", () => {
    for (const r of v3) {
      const sources = r.optIn
        ? []
        : r.sources.flatMap((s) => (s.kind === "genre" ? [s.name] : []));
      for (const name of [...sources, ...(r.filters?.genres ?? [])]) {
        expect({
          key: r.key,
          name,
          ok:
            TMDB_GENRES.has(name) ||
            SCRAPER_GENRES.has(name) ||
            (EXEMPT_AT_6.get(r.key)?.has(name) ?? false) ||
            (EXEMPT_AT_7.get(r.key)?.has(name) ?? false) ||
            (EXEMPT_AT_8.get(r.key)?.has(name) ?? false),
        }).toEqual({ key: r.key, name, ok: true });
      }
    }
  });

  // What an opt-in recipe holds back from the leftovers never narrows at the swap: it keeps every catalog-2 source,
  // excludes nothing catalog 2 did not, and filters no more than catalog 2 did.
  it("theOptInRecipesKeepEveryCatalogTwoSource", () => {
    const optIn = v2.filter((r) => r.optIn);
    expect(optIn.length).toBeGreaterThan(0);
    for (const old of optIn) {
      const now = recipe(old.key);
      expect(now.optIn).toBe(true);
      const lost = old.sources.filter((s) => !hasEqual(now.sources, s));
      expect({ key: old.key, lost }).toEqual({ key: old.key, lost: [] });
      const added = now.exclusions.filter((s) => !hasEqual(old.exclusions, s));
      expect({ key: old.key, added }).toEqual({ key: old.key, added: [] });
      // No filter where catalog 2 had none (one, if catalog 2 had it, must be the same).
      expect({
        key: old.key,
        ok: now.filters === null || isDeepStrictEqual(now.filters, old.filters),
      }).toEqual({ key: old.key, ok: true });
    }
  });

  it("everyRecipeIsThemedAndCurated", () => {
    for (const r of v3) {
      expect({ key: r.key, themed: r.theme !== null }).toEqual({
        key: r.key,
        themed: true,
      });
      expect({ key: r.key, ordering: r.ordering }).toEqual({
        key: r.key,
        ordering: "curated",
      });
      expect({ key: r.key, hints: r.collectionHints }).toEqual({
        key: r.key,
        hints: [],
      });
    }
  });

  it("theFourAnimeChannelsAreAnimeOnly", () => {
    expect(
      new Set(v3.filter((r) => themeOf(r).animeOnly).map((r) => r.key)),
    ).toEqual(animeOnlyKeys);
  });

  it("noKidRecipeHasFamilyAndTheFamilyBandHasTwoThatDo", () => {
    expect(
      v3
        .filter((r) => r.kidSafe && hasEqual(r.sources, genre("Family")))
        .map((r) => r.key),
    ).toEqual([]);
    const inFamilyBand = v3.filter(
      (r) => r.band === "family" && hasEqual(r.sources, genre("Family")),
    );
    expect(inFamilyBand.map((r) => r.key)).toEqual([
      "rainy-day-matinee",
      "popcorn-matinee",
      "prime-time-pals",
    ]);
  });

  it("laughTrackIsComedyAloneAndComedyCountyIsGenreComedy", () => {
    const laugh = recipe("laugh-track");
    expect(laugh.sources).toEqual([
      genre("Comedy"),
      tag("sitcom"),
      tag("situation comedy"),
    ]);
    // Catalog 5 (#786) narrowed this from every TMDB genre but Comedy, Family and Romance (catalogGaps.test.ts).
    const notASitcom = [
      "Animation",
      "Documentary",
      "Reality",
      "News",
      "Talk",
      "Soap",
    ];
    const twists = recipe("satire-desk").filters?.genres ?? [];
    const shape = ["Horror", "Thriller"];
    expect(new Set(laugh.filters?.notGenres)).toEqual(
      new Set([...notASitcom, ...shape, ...twists]),
    );
    const county = recipe("satire-desk");
    expect(county.name).toBe("Oddly Funny");
    expect(county.personality).toBe(
      "Comedy with a twist of something else, in half-hour bites.",
    );
    expect(county.sources).toEqual([genre("Comedy")]);
    expect(county.filters?.genres).toEqual([
      "Crime",
      "Action",
      "Mystery",
      "Fantasy",
      "Science Fiction",
      "Music",
      "Action & Adventure",
      "Sci-Fi & Fantasy",
    ]);
  });

  it("oddlyFunnyKeepsSatireDesksKeyAndLivesInGeneral", () => {
    const county = recipe("satire-desk");
    expect(county.number).toBe(190);
    expect(county.band).toBe("general");
  });

  it("theFormatPromisesAreWhereTheyShouldBe", () => {
    const matinee = recipe("rainy-day-matinee");
    // Catalog 16 (#1002): no format bonus, it would out-home the Popcorn and Toons channels.
    expect(matinee.theme?.format).toBeNull();
    expect(matinee.filters?.kind).toBe("movie");
    for (const key of ["laugh-track", "satire-desk"]) {
      const r = recipe(key);
      expect({ key, format: r.theme?.format }).toEqual({
        key,
        format: "shortSeries",
      });
      expect({ key, kind: r.filters?.kind }).toEqual({ key, kind: "episode" });
      expect({ key, max: r.filters?.maxRuntimeMinutes }).toEqual({
        key,
        max: 35,
      });
      expect({
        key,
        animation: (r.filters?.notGenres ?? []).includes("Animation"),
      }).toEqual({ key, animation: true });
    }
    const promised = new Set(
      v3.filter((r) => r.theme?.format != null).map((r) => r.key),
    );
    expect(promised).toEqual(new Set(["laugh-track", "satire-desk"]));
  });

  it("mustAlsoMatchFiltersAreWhereTheyShouldBe", () => {
    const kungFu = recipe("kung-fu-theater").filters;
    expect(kungFu?.genres).toEqual([
      "Action",
      "Adventure",
      "Drama",
      "Fantasy",
      "History",
      "Martial Arts",
    ]);
    expect(kungFu?.notGenres).toEqual(["Science Fiction", "Sci-Fi"]);
    expect(recipe("deep-space-drift").filters?.genres).toEqual([
      "Science Fiction",
      "Sci-Fi & Fantasy",
    ]);
    expect(recipe("creature-feature").filters?.genres).toEqual([
      "Horror",
      "Science Fiction",
      "Thriller",
    ]);
    expect(recipe("cartoons-after-dark").filters?.genres).toEqual([
      "Animation",
    ]);
    expect(recipe("rubber-suit-theatre").filters?.genres).toEqual([
      "Science Fiction",
      "Horror",
      "Action",
      "Adventure",
      "Fantasy",
      "Thriller",
      "Sci-Fi & Fantasy",
      "Action & Adventure",
    ]);
  });

  it("aV2CollectionHintBecomesAnExactCollectionAnchorUnlessAnAnchorCoversIt", () => {
    const dino = recipe("critter-channel").theme?.anchors;
    expect(dino).toEqual([
      { kind: "collection", match: exactMatcher("Dinosaurs") },
    ]);
    // Covered by a prototype anchor, so not added twice.
    const westerns = recipe("dusty-trails").theme?.anchors ?? [];
    expect(westerns).toHaveLength(1);
  });

  it("noRecipeHasCollectionHints", () => {
    expect(v3.every((r) => r.collectionHints.length === 0)).toBe(true);
  });

  // What catalog 2 promised, as frozen in its manifest, and in catalog order.
  it("keysNumbersBandsCeilingsAndOptInMatchCatalogTwo", () => {
    const kept = new Set(
      v3.map((r) => r.key).filter((k) => !NEW_SINCE_2.has(k)),
    );
    // Catalog 9 retired three of catalog 2's recipes (#995).
    const live = (keys: Iterable<string>) =>
      new Set([...keys].filter((k) => !StarterCatalog.retiredKeys.has(k)));
    expect(live(v2.map((r) => r.key))).toEqual(kept);
    expect(live(CATALOG_MANIFEST_V2.recipes.keys())).toEqual(kept);
    for (const now of v3.filter((x) => !NEW_SINCE_2.has(x.key))) {
      const old = CATALOG_MANIFEST_V2.recipes.get(now.key);
      // The waived renumberings of catalogs 8, 12 and 13 (#1002, #592, #1000); the Kids band of catalog 2 is the three
      // young bands now.
      const waived =
        NUMBERS_WAIVED_AT_13.get(now.key) ??
        NUMBERS_WAIVED_AT_12.get(now.key) ??
        NUMBERS_WAIVED_AT_8.get(now.key);
      expect({ key: now.key, number: now.number }).toEqual({
        key: now.key,
        number: waived ?? old?.number,
      });
      const rebanded =
        old?.band === "kids" ||
        NUMBERS_WAIVED_AT_12.has(now.key) ||
        NUMBERS_WAIVED_AT_13.has(now.key);
      expect({ key: now.key, band: now.band }).toEqual({
        key: now.key,
        band: rebanded ? bandOf(now.number) : old?.band,
      });
      expect({ key: now.key, maxRating: now.maxRating }).toEqual({
        key: now.key,
        maxRating: ceilingChangedSince2(now.key) ?? old?.maxRating,
      });
      expect({ key: now.key, optIn: now.optIn }).toEqual({
        key: now.key,
        optIn: old?.optIn,
      });
    }
  });

  it("grownUpRecipesKeepTheKidsGenreExclusionsAndAnimeAndKidRecipesHaveNone", () => {
    const kidsGenres = KIDS_GENRES.map(genre);
    for (const r of v3) {
      if (
        r.maxRating !== null &&
        (!NEW_SINCE_2.has(r.key) || PLAIN_NEW_AT_31.has(r.key))
      ) {
        expect({ key: r.key, exclusions: r.exclusions }).toEqual({
          key: r.key,
          exclusions: [],
        });
        continue;
      }
      expect({
        key: r.key,
        kidsGenresExcluded: kidsGenres.every((g) => hasEqual(r.exclusions, g)),
      }).toEqual({ key: r.key, kidsGenresExcluded: true });
      const excludesAnime =
        hasEqual(r.exclusions, genre("Anime")) &&
        hasEqual(r.exclusions, tag("anime"));
      // An opt-in recipe keeps catalog 2's exclusions exactly: its holdback never narrows.
      expect({ key: r.key, excludesAnime }).toEqual({
        key: r.key,
        excludesAnime: !animeOnlyKeys.has(r.key) && !r.optIn,
      });
    }
  });

  it("guestOnlyIsExactlyTheYearRangeRecipes", () => {
    const expected = new Set([
      "flipbook",
      "rabbit-ears",
      "shag-carpet",
      "neon-decade",
      "dial-up",
      "flip-phone",
      "binge-row",
      "fresh-cut",
      "silver-screen",
    ]);
    expect(new Set(v3.filter((r) => r.guestOnly).map((r) => r.key))).toEqual(
      expected,
    );
  });

  it("everyKidRecipeStaysKidSafe", () => {
    for (const now of v3.filter((r) => r.kidSafe)) {
      const old = v2.filter((r) => r.key === now.key);
      expect(old).toHaveLength(1);
      expect({ key: now.key, maxRating: now.maxRating }).toEqual({
        key: now.key,
        maxRating: ceilingChangedSince2(now.key) ?? old[0].maxRating,
      });
      expect({
        key: now.key,
        themeStudios: themeOf(now).themeStudios,
      }).toEqual({ key: now.key, themeStudios: [] });
      // No kid recipe gains a genre source its live recipe did not have (but Little Farm at catalog 6, #591).
      const oldGenres = [
        ...old[0].sources.filter((s) => s.kind === "genre"),
        ...(GENRES_GAINED_AT_6.get(now.key) ?? []),
      ];
      for (const g of now.sources.filter((s) => s.kind === "genre")) {
        expect({
          key: now.key,
          genre: g,
          known: hasEqual(oldGenres, g),
        }).toEqual({ key: now.key, genre: g, known: true });
      }
      assertAnchorsPassTheKidHold(now);
    }
  });

  it("theAnchorPortIsPinnedPerRecipe", () => {
    const actual = new Map(
      v3
        .filter((r) => themeOf(r).anchors.length > 0)
        .map((r): [string, string] => [r.key, anchorPin(r)]),
    );
    expect(actual).toEqual(ANCHOR_PINS);
  });

  // #998: a title whose only genre is Martial Arts (TVDb) reaches Fists & Fury; the filter must not drop it.
  it("aMartialArtsOnlyTitleLandsOnKungFuTheater", () => {
    const kungFu = recipe("kung-fu-theater");
    const only = movie(idOf(1), { genres: ["Martial Arts"] });
    const withFamily = movie(idOf(2), { genres: ["Martial Arts", "Family"] });
    const comedy = movie(idOf(3), { genres: ["Comedy"] });
    const kungFuRules = rules([...kungFu.sources], {
      filters: kungFu.filters,
      formatVersion: 3,
    });
    const pool = evaluatePool(
      kungFuRules,
      snapshot({ items: [only, withFamily, comedy] }),
      POOL_OPEN,
    );
    expect(pool.items.map((it) => it.id)).toEqual([idOf(1), idOf(2)]);
  });

  it("theThemeStudiosArePinnedPerRecipe", () => {
    const actual = new Map(
      v3
        .filter((r) => themeOf(r).themeStudios.length > 0)
        .map((r): [string, string] => [r.key, studioPin(r)]),
    );
    expect(actual).toEqual(STUDIO_PINS);
  });
});
