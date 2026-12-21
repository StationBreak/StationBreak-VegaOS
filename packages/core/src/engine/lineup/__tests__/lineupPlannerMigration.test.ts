// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import {
  CollectionNames,
  type RuleItem,
  type RuleSnapshot,
} from "../../../model/types";
import {
  NO_EXTRAS,
  orderingMode,
  spreadsDayEnd,
  usesStudios,
  type Source,
} from "../../../rules/types";
import { filterExtras } from "../../extrasFilter";
import { isMadeForKids, KID_HOLD_VERSION_NAME } from "../../kidHold";
import { evaluatePool } from "../../poolEvaluator";
import {
  copyRecipe,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import {
  CATALOG_V2_LEFTOVERS,
  CATALOG_V2_RECIPES,
} from "../../../testing/catalogV2Recipes";
import { rules } from "../../../testing/curationFixtures";
import {
  QUALIFYING_ITEMS,
  channelOf,
  copyChannel,
  libraryOf,
  nextDayStart,
  onKeys,
  planOf,
  starterOf,
  withChannel,
} from "../../../testing/plannerFixtures";
import { collection, idOf, movie, snapshot } from "../../../testing/snapshots";
import {
  channelNumber,
  createLineup,
  createLineupChannel,
  customSource,
  starterSource,
  starterWithPrevious,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupDefaults } from "../lineupDefaults";
import { rolled, rulesFor } from "../lineupRoll";
import {
  basePolicyOf,
  isKidChannel,
  policyOfChannel,
  policyOfRecipe,
} from "../kidStatus";
import type { Recipe, StarterCatalogView } from "../recipe";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";
import { POOL_KIDS_ONLY } from "../../poolPolicy";
import { Ceilings } from "../channelDays";
import { withinLimit } from "../../../rules/rating";
import type { Theme } from "../theme";
import { TMDB_GENRES } from "../tmdbGenres";

// Ported from LineupPlannerMigrationTest.kt: the catalog swap from version 2 to version 3 (spec 23, Task 23): a lineup
// from a file before version 3 has its viewer's choices inferred once (A7, E7), its unedited starters take the new
// rules from the next boundary (D1), and the selection runs; nothing of today changes, and the curation basis at the
// swap is empty (F2).

const noon = 12n * 3_600_000n;
const boundary = nextDayStart(noon);

// The hidden starters of the keeper-order test: the room has twelve places beyond the 48 on the air.
const HIDDEN = 12;

const STUDIO_KEY = "echo";

const keys: readonly (readonly [string, number])[] = [
  ["tots", 10],
  ["alpha", 110],
  ["bravo", 120],
  ["charlie", 210],
  ["delta", 310],
  ["echo", 410],
];
const plain: Recipe[] = [
  ...keys.map(([k, n]) => recipeOf(k, n)),
  recipeOf("late", 520, { optIn: true }),
];
const v1 = testCatalog(plain, { version: 1 });
const v2 = testCatalog(plain, { version: 2 });

const EMPTY_THEME: Theme = {
  anchors: [],
  themeStudios: [],
  format: null,
  animeOnly: false,
};

function themed(recipe: Recipe): Recipe {
  return copyRecipe(recipe, { ordering: "curated", theme: EMPTY_THEME });
}

function genreSource(name: string): Source {
  return { kind: "genre", name, extras: NO_EXTRAS };
}

function tagSource(name: string): Source {
  return { kind: "tag", name, extras: NO_EXTRAS };
}

// Catalog 3: the same keys, numbers and bands, every recipe themed and also taking a genre nothing has, so its rules
// change and its pool does not.
function v3(change: (recipe: Recipe) => Recipe = (r) => r): StarterCatalogView {
  return testCatalog(
    plain.map((r) =>
      themed(
        change(
          copyRecipe(r, {
            sources: [...r.sources, genreSource(`${r.key} v3`)],
          }),
        ),
      ),
    ),
    { version: 3 },
  );
}

// Every channel fills; the runtimes rank tots, alpha, bravo, charlie, delta, echo.
const fills: ReadonlyMap<string, number> = new Map([
  ["tots", 40],
  ["alpha", 38],
  ["bravo", 36],
  ["charlie", 34],
  ["delta", 30],
  ["echo", 28],
  ["late", 30],
]);

function plus(
  base: ReadonlyMap<string, number>,
  ...extra: (readonly [string, number])[]
): Map<string, number> {
  return new Map([...base, ...extra]);
}

// A lineup from a file before version 3: chosen at 1,000 under catalog 2, the viewer's switch-ons unknown.
function before(
  catalog: StarterCatalogView = v2,
  library: RuleSnapshot = libraryOf(fills),
): Lineup {
  const lineup = planOf(null, library, catalog);
  expect(lineup.finalised).toBe(true);
  return createLineup({ ...lineup, viewerChoicesKnown: false });
}

function swap(
  lineup: Lineup,
  library: RuleSnapshot = libraryOf(fills),
  catalog: StarterCatalogView = v3(),
): Lineup {
  return planOf(lineup, library, catalog, {
    nowMs: noon,
    boundaryMs: boundary,
  });
}

// `count` of the viewer's own channels, on, numbered from 600: each holds a place, so the old top is smaller.
// The own channels that leave the older planner's room four starters, from the current cap (the room is computed, not fixed).
const ROOM_FOR_FOUR = LineupDefaults.CAP - 2 - 4;

function withCustoms(lineup: Lineup, count: number): Lineup {
  return createLineup({
    ...lineup,
    channels: [
      ...lineup.channels,
      ...Array.from({ length: count }, (_, i) =>
        createLineupChannel({
          id: channelId(`custom:${i}`),
          defaultNumber: 600 + i,
          numberOverride: null,
          nameOverride: null,
          state: "on",
          source: customSource(rules([genreSource(`mine ${i}`)])),
          onSinceMs: 1_000n,
        }),
      ),
    ],
  });
}

// Task 6 (the spread day end): catalogs 3 and 4 have the same recipes, one of them ([STUDIO_KEY]) with a studio
// source, and foxtrot, which nothing fills. The bump to 4 moves every unedited starter to format 5 through the
// keeper path: from the boundary for one on the air, at once for one that is not.
function spreadCatalog(version: number): StarterCatalogView {
  const recipes = [...plain, recipeOf("foxtrot", 130)].map((r) => {
    const studios: Source[] =
      r.key === STUDIO_KEY
        ? [{ kind: "studio", name: "Studio E", extras: NO_EXTRAS }]
        : [];
    return themed(copyRecipe(r, { sources: [...r.sources, ...studios] }));
  });
  return testCatalog(recipes, { version });
}

// A starter's rules (and previous rules) as an older app wrote them, at `version`.
function withStarterAt(lineup: Lineup, key: string, version: number): Lineup {
  return withChannel(lineup, key, (c) => {
    const source = starterOf(c);
    return copyChannel(c, {
      source: starterSource({
        ...source,
        rules: { ...source.rules, formatVersion: version },
      }),
    });
  });
}

// A lineup chosen under catalog 3 by an app before Task 6: its starters say 3, the studio one 4 (ADR-0026).
function underCatalog3(): Lineup {
  const chosen = planOf(null, libraryOf(fills), spreadCatalog(3));
  return chosen.channels.reduce((lineup, channel) => {
    const source = channel.source.kind === "starter" ? channel.source : null;
    if (source === null) return lineup;
    const version = usesStudios(source.rules) ? 4 : 3;
    return withStarterAt(lineup, source.recipeKey, version);
  }, chosen);
}

function leftoversOf(lineup: Lineup): LineupChannel[] {
  return lineup.channels.filter((c) => c.source.kind === "leftovers");
}

// Catalog 2 as it shipped, for a lineup chosen before the swap.
const real2: StarterCatalogView = testCatalog(CATALOG_V2_RECIPES, {
  version: 2,
  leftovers: CATALOG_V2_LEFTOVERS,
});

// Thirty half-hour films of every TMDB genre, rated in turn G, PG, R, TV-Y and TV-14, and thirty animated family films
// rated G: enough for most channels of either catalog to fill. Invented IDs only.
let realLibraryCache: RuleSnapshot | null = null;
function realLibrary(): RuleSnapshot {
  if (realLibraryCache === null) {
    const ratings = ["G", "PG", "R", "TV-Y", "TV-14"];
    let next = 0x20000;
    const items: RuleItem[] = [];
    for (const genre of TMDB_GENRES) {
      for (let i = 0; i < 30; i++) {
        items.push(
          movie(idOf(next++), {
            rating: ratings[i % ratings.length] as string,
            genres: [genre],
          }),
        );
      }
    }
    for (let i = 0; i < 30; i++) {
      items.push(
        movie(idOf(next++), { rating: "G", genres: ["Animation", "Family"] }),
      );
    }
    realLibraryCache = snapshot({ items });
  }
  return realLibraryCache;
}

describe("LineupPlanner migration", () => {
  it("anOnOptInStarterReadsAsChosen", () => {
    const lineup = withChannel(before(), "late", (c) =>
      copyChannel(c, { state: "on" }),
    );

    const next = swap(lineup);

    expect(next.viewerChoicesKnown).toBe(true);
    expect(channelOf(next, "late").chosenByViewer).toBe(true);
    // the inference never adds a channel
    expect(channelOf(next, "late").viewerChoice).toBe("touched");
    expect(channelOf(next, "late").state).toBe("on");
    expect(channelOf(next, "late").leavesAtMs).toBeNull();
    // "a starter in the old top is the planner's"
    expect(channelOf(next, "alpha").chosenByViewer).toBe(false);
  });

  // With ROOM_FOR_FOUR of the viewer's own channels and the two leftovers, the older planner's room (`LineupDefaults.CAP`
  // less what is on and not a candidate) is four starters: it would have picked tots, alpha, bravo and charlie, so delta
  // and echo, on all the same, are the viewer's.
  it("anOnStarterOutsideTheOldTopReadsAsChosen", () => {
    const lineup = withCustoms(before(), ROOM_FOR_FOUR);

    const next = swap(lineup);

    for (const key of ["delta", "echo"]) {
      expect(channelOf(next, key).chosenByViewer).toBe(true);
      // `${key} is never an addition`
      expect(channelOf(next, key).viewerChoice).toBe("touched");
      expect(channelOf(next, key).state).toBe("on");
      // `${key} is pinned`
      expect(channelOf(next, key).leavesAtMs).toBeNull();
    }
    for (const key of ["tots", "alpha", "bravo", "charlie"]) {
      expect(channelOf(next, key).chosenByViewer).toBe(false);
    }
    expect(next.viewerChoicesKnown).toBe(true);
  });

  // The old top is what the v2 planner ranked: on the snapshot the planner reads, with the extras taken out (E7).
  // Echo's trailers would lift it above charlie; filtered, they are gone and echo is outside the top.
  it("theOldTopIsRankedOnTheFilteredSnapshot", () => {
    const base = libraryOf(fills);
    const trailers = Array.from({ length: 40 }, (_, i) => {
      const entry = movie(idOf(0x90000 + i), { rating: "G", genres: ["echo"] });
      return {
        ...entry,
        item: { ...entry.item, runtimeMs: 300_000n },
        name: `Trailer ${i}`,
      };
    });
    const raw: RuleSnapshot = {
      ...base,
      items: [...base.items, ...trailers].sort((a, b) =>
        a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0,
      ),
    };
    const filtered = filterExtras(raw).snapshot;
    // "the filter takes the trailers out"
    expect(filtered.items.length).toBe(base.items.length);
    const lineup = withCustoms(before(), ROOM_FOR_FOUR);

    const next = swap(lineup, filtered);

    // "outside the top on the filtered snapshot"
    expect(channelOf(next, "echo").chosenByViewer).toBe(true);
    expect(channelOf(next, "charlie").chosenByViewer).toBe(false);
    // On the raw snapshot echo would be in the top and charlie out: the snapshot decides.
    const unfiltered = swap(lineup, raw);
    expect(channelOf(unfiltered, "echo").chosenByViewer).toBe(false);
    expect(channelOf(unfiltered, "charlie").chosenByViewer).toBe(true);
  });

  it("aLineupWhoseChoicesAreKnownInfersNothing", () => {
    const lineup = createLineup({
      ...withCustoms(before(), ROOM_FOR_FOUR),
      viewerChoicesKnown: true,
    });

    const next = swap(lineup);

    expect(next.channels.every((c) => !c.chosenByViewer)).toBe(true);
  });

  // D1: today keeps catalog 2. Every starter on the air, hidden or opt-in (what airs today, and what the leftovers
  // withhold today) keeps its catalog 2 rules for today and takes the current catalog's at the boundary; no channel
  // goes on or off the air before it.
  it("theCatalogSwapLeavesTodayUnchanged", () => {
    const lineup = withChannel(
      before(real2, realLibrary()),
      "laugh-track",
      (c) => copyChannel(c, { state: "userHidden", viewerChoice: "touched" }),
    );

    const next = swap(lineup, realLibrary(), StarterCatalog);

    expect(next.catalogVersion).toBe(StarterCatalog.VERSION);
    const byId = new Map(lineup.channels.map((c) => [c.id.value, c] as const));
    let held = 0;
    for (const channel of next.channels) {
      // The channels catalog 8 adds (the new young ones and the Family and Teen leftovers) join at the swap.
      const old = byId.get(channel.id.value);
      if (old === undefined) continue;
      const onToday = old.state === "on";
      const nowOn = channel.state === "on" && channel.onSinceMs <= noon;
      // `${channel.id} is on the air today exactly as before`
      expect(nowOn).toBe(onToday);
      const source = channel.source.kind === "starter" ? channel.source : null;
      const optIn =
        source !== null &&
        (StarterCatalog.recipe(source.recipeKey) as Recipe).optIn;
      // What airs today, and what the leftovers withhold today (a hidden starter, an opt-in one).
      const readToday = onToday || old.state === "userHidden" || optIn;
      if (source !== null && readToday) {
        // `${id}: today's rules are catalog 2's`
        expect(rulesFor(source, noon)).toEqual(starterOf(old).rules);
        // `${id} from the boundary`
        expect(orderingMode(rulesFor(source, boundary))).toBe("curated");
        expect(source.rulesFromMs).toBe(boundary);
        held++;
      }
    }
    // `starters on the air, hidden or opt-in: ${held}`
    expect(held).toBeGreaterThan(10);
    // "the leftovers channels are as they were"
    const asTheyWere = (list: readonly LineupChannel[]) =>
      new Map(list.map((c) => [c.id.value, [c.source, c.state]] as const));
    const oldLeftovers = asTheyWere(leftoversOf(lineup));
    const nowLeftovers = asTheyWere(
      leftoversOf(next).filter((c) => oldLeftovers.has(c.id.value)),
    );
    expect(nowLeftovers).toEqual(oldLeftovers);
  });

  // To the current catalog (4: catalog 3's recipes, starters at format 5).
  it("aCatalogTwoLineupMovesToTheCurrentCatalogKeepingNumbersKeysAndSeeds", () => {
    const lineup = before(real2, realLibrary());

    const next = swap(lineup, realLibrary(), StarterCatalog);

    expect(next.catalogVersion).toBe(StarterCatalog.VERSION);
    expect(next.viewerChoicesKnown).toBe(true);
    // Catalog 8 adds the nine young channels and the Family and Teen leftovers, and catalogs 21 to 31 the eleven channels named
    // below (as the reference's test lists them); every old channel stays.
    const joined = new Set(
      next.channels
        .map((c) => c.id.value)
        .filter((id) => !lineup.channels.some((c) => c.id.value === id)),
    );
    expect(joined).toEqual(
      new Set([
        ...[
          "big-screen-toons",
          "popcorn-matinee",
          "starship-sunday",
          "prime-time-pals",
          "homeroom",
          "mask-and-mantle",
          "level-up",
          "popcorn-epic",
          "nervous-laughter",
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
        ].map((k) => `starter:${k}`),
        "leftovers:family-odds-and-ends",
        "leftovers:teen-odds-and-ends",
      ]),
    );
    // Catalog 8 moved the numbers (the owner's pre-release waiver): every channel takes the catalog's, none twice (#222).
    const numbers = next.channels
      .map((c) => channelNumber(c))
      .filter((n): n is number => n !== null);
    expect(numbers.length).toBe(new Set(numbers).size);
    const byId = new Map(next.channels.map((c) => [c.id.value, c] as const));
    const retiredSeen = new Set<string>();
    for (const old of lineup.channels) {
      const now = byId.get(old.id.value) as LineupChannel;
      const key = old.id.value.slice(old.id.value.indexOf(":") + 1);
      // A retired recipe (catalog 9, #995) leaves as a custom channel: same ID, number and rules, nothing else.
      if (
        old.source.kind === "starter" &&
        StarterCatalog.retiredKeys.has(key)
      ) {
        expect({ id: old.id.value, n: channelNumber(now) }).toEqual({
          id: old.id.value,
          n: channelNumber(old),
        });
        expect(now.source).toEqual(customSource(old.source.rules));
        // The kids-only hold is read from the ID's key, so it survives (#1044).
        expect(isKidChannel(now)).toBe(isKidChannel(old));
        expect(basePolicyOf(now).kind === "kidsOnly").toBe(
          basePolicyOf(old).kind === "kidsOnly",
        );
        retiredSeen.add(key);
        continue;
      }
      // The others take the catalog's number (a recipe's, or the leftovers channel's).
      const expected =
        StarterCatalog.recipe(key)?.number ??
        StarterCatalog.leftovers.find((l) => l.key === key)?.number;
      expect({ id: old.id.value, n: channelNumber(now) }).toEqual({
        id: old.id.value,
        n: expected,
      });
      if (old.source.kind !== "starter") continue;
      const source = old.source;
      expect(starterOf(now).rules.seed).toBe(source.rules.seed);
      expect(starterOf(now).rules.timing).toEqual(source.rules.timing);
      expect(starterOf(now).recipeKey).toBe(source.recipeKey);
      expect(starterOf(now).edited).toBe(false);
      // Catalog 3's rules: programmed, from the boundary for one on the air.
      expect(orderingMode(starterOf(now).rules)).toBe("curated");
    }
    expect(retiredSeen).toEqual(StarterCatalog.retiredKeys);
  });

  // A starter of a file before version 2 that the planner put on (in the old top) is untouched: the selection decides
  // it again, for the days from the boundary. Under catalog 3 alpha has nothing, so it leaves then.
  it("anUntouchedV1StarterIsReselectedAtTheBoundary", () => {
    const lineup = before(v1);
    const catalog = v3((r) =>
      r.key === "alpha" ? copyRecipe(r, { sources: [genreSource("gone")] }) : r,
    );

    const next = swap(lineup, libraryOf(fills), catalog);

    const alpha = channelOf(next, "alpha");
    expect(alpha.chosenByViewer).toBe(false);
    // "on the air until the boundary"
    expect(alpha.state).toBe("on");
    expect(alpha.leavesAtMs).toBe(boundary);
    expect(alpha.shelfReason).toBe("empty");
    expect(rulesFor(starterOf(alpha), noon)).toEqual(
      starterOf(channelOf(lineup, "alpha")).rules,
    );
    expect(channelOf(rolled(next, boundary), "alpha").state).toBe("shelf");
  });

  // LOW-3 (Task 20): a starter the swap's selection picks off the shelf starts at the boundary, never mid-day.
  it("aStarterPickedAtTheSwapStartsAtTheBoundary", () => {
    const withFoxtrot = testCatalog([...v2.recipes, recipeOf("foxtrot", 130)], {
      version: 2,
    });
    // Foxtrot did not fill under catalog 2, so it waits on the shelf; under catalog 3 it takes "foxtrot new".
    const lineup = before(withFoxtrot);
    expect(channelOf(lineup, "foxtrot").state).toBe("shelf");
    const catalog = testCatalog(
      [
        ...v3().recipes,
        themed(
          recipeOf("foxtrot", 130, { sources: [genreSource("foxtrot new")] }),
        ),
      ],
      { version: 3 },
    );
    const library = libraryOf(plus(fills, ["foxtrot new", QUALIFYING_ITEMS]));

    const next = swap(lineup, library, catalog);

    const foxtrot = channelOf(next, "foxtrot");
    expect(foxtrot.state).toBe("on");
    // "on from the boundary, not from now"
    expect(foxtrot.onSinceMs).toBe(boundary);
    expect(starterOf(foxtrot).rules.sources).toContainEqual(
      genreSource("foxtrot new"),
    );
  });

  it("touchedChannelsKeepTheirState", () => {
    const edited = rules([genreSource("mine")]);
    let lineup = before();
    lineup = withChannel(lineup, "bravo", (c) =>
      copyChannel(c, { state: "userHidden", viewerChoice: "touched" }),
    );
    lineup = withChannel(lineup, "charlie", (c) =>
      copyChannel(c, { numberOverride: 299, viewerChoice: "touched" }),
    );
    lineup = withChannel(lineup, "delta", (c) =>
      copyChannel(c, {
        source: starterSource({
          recipeKey: "delta",
          edited: true,
          rules: edited,
        }),
      }),
    );

    const next = swap(lineup);

    expect(channelOf(next, "bravo").state).toBe("userHidden");
    const charlie = channelOf(next, "charlie");
    expect(channelNumber(charlie)).toBe(299);
    expect(charlie.state).toBe("on");
    // "the viewer's number pins it"
    expect(charlie.leavesAtMs).toBeNull();
    // "an edited starter is never touched"
    expect(channelOf(next, "delta")).toBe(channelOf(lineup, "delta"));
  });

  it("customChannelsAreUntouched", () => {
    const l = withCustoms(before(), 3);
    const hidden = channelId("custom:1");
    const lineup = createLineup({
      ...l,
      channels: l.channels.map((c) =>
        c.id.value === hidden.value
          ? copyChannel(c, { state: "userHidden" })
          : c,
      ),
    });

    const next = swap(lineup);

    for (const custom of lineup.channels.filter(
      (c) => c.source.kind === "custom",
    )) {
      const found = next.channels.filter((c) => c.id.value === custom.id.value);
      expect(found.length).toBe(1);
      expect(found[0]).toEqual(custom);
    }
  });

  // F2: no day before the boundary has programmed rules, so today's curated on-set is empty; tomorrow's is not.
  it("theBasisAtTheSwapIsEmpty", () => {
    const next = swap(before());

    expect(next.curationBasis).toEqual({
      fromMs: boundary,
      on: new Set(),
      household: true,
    });
    const programmed = next.channels.filter(
      (c) =>
        c.state === "on" &&
        c.leavesAtMs === null &&
        c.source.kind === "starter" &&
        orderingMode(c.source.rules) === "curated",
    );
    // "the next day is curated"
    expect(programmed.length > 0).toBe(true);
  });

  // Every kid starter is held to made-for-kids content (kid-hold-15) under its catalog 2 rules today and the current
  // catalog's from the boundary, as the planner and the day build read it.
  it("kidChannelsOnlyEverSeeKidHoldFifteen", () => {
    expect(KID_HOLD_VERSION_NAME).toBe("kid-hold-15");
    const library = realLibrary();
    const next = swap(before(real2, library), library, StarterCatalog);

    let checked = 0;
    const kids = next.channels.filter((c) => {
      const source = c.source.kind === "starter" ? c.source : null;
      return (
        source !== null &&
        (StarterCatalog.recipe(source.recipeKey) as Recipe).band === "kids"
      );
    });
    expect(kids.length > 0).toBe(true);
    for (const channel of kids) {
      const source = starterOf(channel);
      const recipe = StarterCatalog.recipe(source.recipeKey) as Recipe;
      expect(policyOfChannel(channel, next)).toEqual(POOL_KIDS_ONLY);
      expect(policyOfRecipe(recipe)).toEqual(POOL_KIDS_ONLY);
      for (const r of [rulesFor(source, noon), source.rules]) {
        const pool = evaluatePool(r, library, POOL_KIDS_ONLY);
        for (const item of pool.items) {
          const entry = library.items.filter((e) => e.item.id === item.id);
          expect(entry.length).toBe(1);
          expect(isMadeForKids(entry[0] as RuleItem, null)).toBe(true);
        }
        checked += pool.items.length;
      }
    }
    // "no kid channel aired anything"
    expect(checked > 0).toBe(true);
  });

  // While catalog 3 waits for a collection pass, a catalog-2 lineup is held: nothing switches on or off, no rules
  // change and its choices stay unknown, so the swap infers them from the lineup as it was.
  it("aWaitingCatalogThreeHoldsACatalogTwoLineup", () => {
    const withFoxtrot = testCatalog([...v2.recipes, recipeOf("foxtrot", 130)], {
      version: 2,
    });
    const lineup = before(withFoxtrot);
    const catalog = testCatalog(
      [...v3().recipes, themed(recipeOf("foxtrot", 130))],
      { version: 3 },
    );
    // An incremental sync: foxtrot fills now, charlie is empty.
    const incremental = libraryOf(
      plus(fills, ["foxtrot", QUALIFYING_ITEMS], ["charlie", 0]),
      { collectionsSynced: false },
    );

    const held = swap(lineup, incremental, catalog);

    expect(held.catalogVersion).toBe(2);
    expect(onKeys(held)).toEqual(onKeys(lineup));
    expect(held.channels.every((c) => c.leavesAtMs === null)).toBe(true);
    expect(held.viewerChoicesKnown).toBe(false);
    for (const channel of held.channels) {
      const old = lineup.channels.filter(
        (c) => c.id.value === channel.id.value,
      );
      expect(old.length).toBe(1);
      expect(channel.source).toEqual((old[0] as LineupChannel).source);
    }
  });

  // The keepers' copies stay within the file's bound when a newer catalog adds recipes: the room counts the starters
  // the plan ends with, the added ones included. 95 starters, half of them hidden, then a catalog of 110
  // (`MAX_CATALOG_STARTERS`).
  it("theKeeperRoomCountsTheRecipesANewerCatalogAdds", () => {
    const keysOf = Array.from(
      { length: 95 },
      (_, i) => [`r${i}`, 200 + i] as const,
    );
    const older = testCatalog(
      keysOf.map(([k, n]) => recipeOf(k, n)),
      { version: 2 },
    );
    const library = libraryOf(
      new Map(keysOf.map(([k]) => [k, QUALIFYING_ITEMS] as const)),
    );
    const chosen = planOf(null, library, older);
    const lineup = createLineup({
      ...chosen,
      channels: chosen.channels.map((c) =>
        c.source.kind === "starter" && c.state === "shelf"
          ? copyChannel(c, { state: "userHidden", viewerChoice: "touched" })
          : c,
      ),
    });
    const hidden = lineup.channels.filter(
      (c) => c.state === "userHidden",
    ).length;
    // `${hidden} hidden`
    expect(hidden).toBeGreaterThanOrEqual(45);
    const more = Array.from({ length: 15 }, (_, i) =>
      recipeOf(`n${i}`, 300 + i),
    );
    const newer = testCatalog(
      [
        ...older.recipes.map((r) =>
          copyRecipe(r, { sources: [...r.sources, genreSource("new")] }),
        ),
        ...more,
      ],
      { version: 3 },
    );

    const next = swap(lineup, library, newer);

    const starters = next.channels.filter((c) => c.source.kind === "starter");
    expect(starters.length).toBe(RecipeResolver.MAX_CATALOG_STARTERS);
    const copies =
      starters.length +
      starters.filter((c) => starterOf(c).previousRules !== null).length;
    // "the room is used to the bound"
    expect(copies).toBe(
      RecipeResolver.MAX_CATALOG_STARTERS + LineupDefaults.KEEPER_COPIES,
    );
    // Without the added recipes in the count the room would be 75 and the copies 185.
    const withoutAdded = swap(
      lineup,
      library,
      testCatalog(newer.recipes.slice(0, 95), { version: 3 }),
    ).channels.filter((c) => c.source.kind === "starter");
    expect(
      withoutAdded.length +
        withoutAdded.filter((c) => starterOf(c).previousRules !== null).length,
    ).toBe(95 + 75);
  });

  // A starter whose rules are above the per-copy budget (an older app resolved without one) keeps no copy in any keeper
  // group, on the air or withholding: it takes the new rules at once (a known edge), and the file bound holds.
  it("aStarterOverThePerCopyBudgetKeepsNoCopyInAnyGroup", () => {
    const oversized = rules(
      Array.from({ length: 200 }, (_, i) =>
        tagSource(`an over-long tag of a much older rules file ${i}`),
      ),
    );
    expect(RecipeResolver.fileBytes(oversized)).toBeGreaterThan(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
    let lineup = before();
    lineup = withChannel(lineup, "bravo", (c) =>
      copyChannel(c, { state: "userHidden", viewerChoice: "touched" }),
    );
    lineup = withChannel(lineup, "charlie", (c) =>
      copyChannel(c, {
        state: "userHidden",
        viewerChoice: "touched",
        source: starterSource({
          ...starterOf(c),
          rules: { ...oversized, timing: starterOf(c).rules.timing },
        }),
      }),
    );
    lineup = withChannel(lineup, "alpha", (c) =>
      copyChannel(c, {
        source: starterSource({
          ...starterOf(c),
          rules: { ...oversized, timing: starterOf(c).rules.timing },
        }),
      }),
    );

    const next = swap(lineup);

    expect(starterOf(channelOf(lineup, "bravo")).rules).toEqual(
      rulesFor(starterOf(channelOf(next, "bravo")), noon),
    );
    expect(starterOf(channelOf(lineup, "delta")).rules).toEqual(
      rulesFor(starterOf(channelOf(next, "delta")), noon),
    );
    for (const key of ["charlie", "alpha"]) {
      const source = starterOf(channelOf(next, key));
      expect(source.previousRules).toBeNull();
      // `${key} takes the new rules at once`
      expect(source.rules.sources).toContainEqual(genreSource(`${key} v3`));
    }
    expect(channelOf(next, "alpha").state).toBe("on");
  });

  // PR 5 final round, item 4: the budget is measured on the larger of the two copies a keeper can end up holding. A
  // starter whose current rules fit but whose pending previous rules do not keeps no copy either: it takes the new
  // rules at once and drops the oversized one, so the file bound holds.
  it("aStarterWhosePreviousRulesAreOverThePerCopyBudgetKeepsNoCopy", () => {
    const oversized = rules(
      Array.from({ length: 200 }, (_, i) =>
        tagSource(`an over-long tag of a much older rules file ${i}`),
      ),
    );
    expect(RecipeResolver.fileBytes(oversized)).toBeGreaterThan(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );
    const lineup = withChannel(before(), "alpha", (c) => {
      const s = starterOf(c);
      const previous = { ...oversized, timing: s.rules.timing };
      return copyChannel(c, {
        source: starterWithPrevious(s, previous, boundary),
      });
    });
    const ownBytes = RecipeResolver.fileBytes(
      starterOf(channelOf(lineup, "alpha")).rules,
    );
    expect(ownBytes).toBeLessThanOrEqual(
      RecipeResolver.STARTER_RULES_BUDGET_BYTES,
    );

    const next = swap(lineup);

    const alpha = starterOf(channelOf(next, "alpha"));
    expect(alpha.previousRules).toBeNull();
    expect(alpha.rulesFromMs).toBeNull();
    // "it takes the new rules at once"
    expect(alpha.rules.sources).toContainEqual(genreSource("alpha v3"));
    // A starter within the budget on both counts still keeps today's rules until the boundary.
    expect(starterOf(channelOf(next, "bravo")).rulesFromMs).toBe(boundary);
  });

  // The opt-in starter's holdback keeps its copy before an ordinary hidden starter's, whatever their numbers. 110
  // starters (the catalog's bound) leave room for 60 keepers: the 48 on the air and twelve more, which go to the opt-in
  // one and the first eleven hidden ones by number; the twelfth hidden one takes the new rules at once.
  it("theOptInStarterKeepsItsCopyBeforeHiddenOnes", () => {
    const keysOf = [
      ...Array.from({ length: 100 }, (_, i) => [`r${i}`, 200 + i] as const),
      ...Array.from({ length: 9 }, (_, i) => [`g${i}`, 300 + i] as const),
    ];
    const older = testCatalog(
      [
        ...keysOf.map(([k, n]) => recipeOf(k, n)),
        recipeOf("late", 520, { optIn: true }),
      ],
      { version: 2 },
    );
    const library = libraryOf(
      plus(new Map(keysOf.map(([k]) => [k, QUALIFYING_ITEMS] as const)), [
        "late",
        QUALIFYING_ITEMS,
      ]),
    );
    const chosen = planOf(null, library, older);
    expect(
      chosen.channels.filter((c) => c.source.kind === "starter").length,
    ).toBe(RecipeResolver.MAX_CATALOG_STARTERS);
    const shelved = chosen.channels.filter(
      (c) => c.state === "shelf" && c.id.value !== "starter:late",
    );
    const hiddenKeys = [...shelved]
      .sort(
        (a, b) => (channelNumber(a) as number) - (channelNumber(b) as number),
      )
      .slice(0, HIDDEN)
      .map((c) => c.id.value.slice(c.id.value.indexOf(":") + 1));
    const lineup = hiddenKeys.reduce(
      (l, key) =>
        withChannel(l, key, (c) =>
          copyChannel(c, { state: "userHidden", viewerChoice: "touched" }),
        ),
      chosen,
    );
    const newer = testCatalog(
      older.recipes.map((r) =>
        copyRecipe(r, { sources: [...r.sources, genreSource("new")] }),
      ),
      { version: 3 },
    );

    const next = swap(lineup, library, newer);

    // "opt-in kept"
    expect(starterOf(channelOf(lineup, "late")).rules).toEqual(
      rulesFor(starterOf(channelOf(next, "late")), noon),
    );
    for (const key of hiddenKeys.slice(0, -1)) {
      expect(starterOf(channelOf(lineup, key)).rules).toEqual(
        rulesFor(starterOf(channelOf(next, key)), noon),
      );
    }
    // The last hidden one is beyond the room.
    const beyond = hiddenKeys[hiddenKeys.length - 1] as string;
    expect(starterOf(channelOf(next, beyond)).previousRules).toBeNull();
  });

  // A hidden opt-in starter follows its recipe on a synced plan, from the boundary (spec 23, D1): what the leftovers
  // withhold for it reaches a collection that appears later, and not before the next day. A hidden starter that is not
  // opt-in is left as it is.
  it("aHiddenOptInStarterFollowsItsRecipeFromTheBoundary", () => {
    const boxId = idOf(0x7000);
    const hinted = testCatalog(
      plain.map((r) =>
        r.key === "late" || r.key === "echo"
          ? copyRecipe(r, { collectionHints: ["Box Set 1"] })
          : r,
      ),
      { version: 2 },
    );
    let lineup = planOf(null, libraryOf(fills), hinted);
    lineup = withChannel(lineup, "late", (c) =>
      copyChannel(c, { state: "userHidden", viewerChoice: "touched" }),
    );
    lineup = withChannel(lineup, "echo", (c) =>
      copyChannel(c, { state: "userHidden", viewerChoice: "touched" }),
    );
    const box = collection(boxId, { name: "Box Set 1" });
    const names = new CollectionNames(new Map([[boxId, "Box Set 1"]]));

    const next = planOf(
      lineup,
      libraryOf(fills, { collections: [box] }),
      hinted,
      { nowMs: noon, names },
    );

    const late = starterOf(channelOf(next, "late"));
    // "today's withheld set stays"
    expect(rulesFor(late, noon)).toEqual(
      starterOf(channelOf(lineup, "late")).rules,
    );
    // "from the boundary it reaches the box set"
    expect(late.rules.sources).toContainEqual({
      kind: "collection",
      id: boxId,
      extras: NO_EXTRAS,
    });
    expect(late.rulesFromMs).toBe(boundary);
    // "a hidden starter is left alone"
    expect(starterOf(channelOf(next, "echo"))).toEqual(
      starterOf(channelOf(lineup, "echo")),
    );
  });

  it("anOnAirUneditedStarterIsAtItsOldVersionTodayAndV7Tomorrow", () => {
    const lineup = underCatalog3();

    const next = swap(lineup, libraryOf(fills), spreadCatalog(4));

    expect(next.catalogVersion).toBe(4);
    for (const [key, old] of [
      ["alpha", 3],
      [STUDIO_KEY, 4],
    ] as const) {
      const channel = channelOf(next, key);
      expect(channel.state).toBe("on");
      const source = starterOf(channel);
      // `${key}: today is as it was`
      expect(rulesFor(source, noon)).toEqual(
        starterOf(channelOf(lineup, key)).rules,
      );
      expect(rulesFor(source, noon).formatVersion).toBe(old);
      expect(rulesFor(source, boundary).formatVersion).toBe(7);
      expect(spreadsDayEnd(rulesFor(source, boundary))).toBe(true);
      expect(source.rulesFromMs).toBe(boundary);
      expect(
        starterOf(channelOf(rolled(next, boundary), key)).rules.formatVersion,
      ).toBe(7);
    }
  });

  it("aShelvedUneditedStarterIsV7AtOnce", () => {
    const lineup = underCatalog3();
    expect(channelOf(lineup, "foxtrot").state).toBe("shelf");
    expect(starterOf(channelOf(lineup, "foxtrot")).rules.formatVersion).toBe(3);

    const next = swap(lineup, libraryOf(fills), spreadCatalog(4));

    const foxtrot = channelOf(next, "foxtrot");
    expect(foxtrot.state).toBe("shelf");
    const source = starterOf(foxtrot);
    expect(source.rules.formatVersion).toBe(7);
    // Nothing of it airs today: at once.
    expect(rulesFor(source, noon).formatVersion).toBe(7);
    expect(source.previousRules).toBeNull();
  });

  it("anEditedStarterKeepsItsVersion", () => {
    const lineup = withChannel(underCatalog3(), "bravo", (c) => {
      const source = starterOf(c);
      return copyChannel(c, {
        source: starterSource({ ...source, edited: true }),
      });
    });

    const next = swap(lineup, libraryOf(fills), spreadCatalog(4));

    // An edited starter is never touched.
    expect(channelOf(next, "bravo")).toBe(channelOf(lineup, "bravo"));
    expect(
      starterOf(channelOf(rolled(next, boundary), "bravo")).rules.formatVersion,
    ).toBe(3);
  });

  // A re-resolve (here a synced plan with no newer catalog) writes the higher of the stored version and the
  // resolver's, which is floored at 5: a stored 5 stays 5, and a stored 3 or 4 moves to 5 at the boundary. So the
  // rules a keeper takes are always at 5, and the keeper path never pairs rules below 5 with previous rules at 5.
  it("aReResolvedStarterKeepsTheHigherOfStoredAndWritten", () => {
    const chosen = planOf(null, libraryOf(fills), spreadCatalog(4));
    expect(starterOf(channelOf(chosen, "bravo")).rules.formatVersion).toBe(7);
    const lineup = withStarterAt(
      withStarterAt(chosen, "alpha", 3),
      STUDIO_KEY,
      4,
    );

    const next = planOf(lineup, libraryOf(fills), spreadCatalog(4), {
      nowMs: noon,
      boundaryMs: boundary,
    });

    expect(next.catalogVersion).toBe(4);
    // A stored 5 is never written lower.
    expect(starterOf(channelOf(next, "bravo"))).toBe(
      starterOf(channelOf(lineup, "bravo")),
    );
    for (const [key, old] of [
      ["alpha", 3],
      [STUDIO_KEY, 4],
    ] as const) {
      const source = starterOf(channelOf(next, key));
      expect(rulesFor(source, noon).formatVersion).toBe(old);
      expect(source.rules.formatVersion).toBe(7);
      expect(source.rulesFromMs).toBe(boundary);
    }
    const pairs = next.channels.flatMap((c) =>
      c.source.kind === "starter" && c.source.previousRules !== null
        ? [c.source]
        : [],
    );
    expect(pairs.length > 0).toBe(true);
    for (const source of pairs) {
      const previous = source.previousRules;
      if (previous === null) throw new Error("a previous copy");
      // `${source.recipeKey} keeps the higher`
      expect(source.rules.formatVersion >= previous.formatVersion).toBe(true);
    }
  });

  // Catalog 9 retires Lights Out and Tall Tales Club (#995). The planner turns a stored copy into a keyless custom channel
  // on its number; the result must still be a kid channel, by the key in its ID (reference #1049, #1044).
  it("aMigratedRetiredKidChannelKeepsItsKidHold", () => {
    const lineup = before(real2, realLibrary());
    for (const [key, shipped] of [
      ["lights-out", 44],
      ["tall-tales-club", 72],
      ["tiny-chefs", 80],
    ] as const) {
      for (const number of [shipped, 20, 150]) {
        const old = lineup.channels.find(
          (c) => c.id.value === `starter:${key}`,
        );
        if (old === undefined) throw new Error(`no ${key} in the lineup`);
        const moved = createLineup({
          ...lineup,
          channels: lineup.channels
            .filter((c) => c.id.value !== old.id.value)
            .filter((c) => channelNumber(c) !== number)
            .concat(
              createLineupChannel({
                ...old,
                defaultNumber: number,
                numberOverride: null,
              }),
            ),
        });
        const next = swap(moved, realLibrary(), StarterCatalog);
        const now = next.channels.find((c) => c.id.value === old.id.value);
        if (now === undefined) throw new Error("the channel vanished");
        expect({
          key,
          number,
          source: now.source.kind,
          kid: isKidChannel(now),
          policy: basePolicyOf(now),
        }).toEqual({
          key,
          number,
          source: "custom",
          kid: true,
          policy: POOL_KIDS_ONLY,
        });
      }
    }
  });
});

// Ported from LineupPlannerMigrationTest.kt (#1148, #562). Device check: a retired starter the viewer never touched must not stay
// on the air as a custom channel at its old number (the Teens band). It leaves at the boundary, never mid-show, and keeps its
// retired number.
describe("a retired starter the viewer never touched", () => {
  const keyOfChannel = (c: LineupChannel): string =>
    c.id.value.slice(c.id.value.indexOf(":") + 1);
  // By ID, so a retired starter that has become a custom channel (same ID) is still found.
  const isRetired = (c: LineupChannel): boolean =>
    c.id.value.startsWith("starter:") &&
    StarterCatalog.retiredKeys.has(keyOfChannel(c));

  function retiredBefore(): Lineup {
    const lineup = createLineup({
      ...before(real2, realLibrary()),
      viewerChoicesKnown: true,
    });
    const retired = lineup.channels.filter(isRetired);
    expect(new Set(retired.map(keyOfChannel))).toEqual(
      StarterCatalog.retiredKeys,
    );
    return createLineup({
      ...lineup,
      channels: lineup.channels.map((c) =>
        retired.includes(c) ? copyChannel(c, { state: "on" }) : c,
      ),
    });
  }

  it("anUntouchedRetiredStarterLeavesAtTheBoundaryAndIsShelvedThen", () => {
    const lineup = retiredBefore();
    const retired = lineup.channels.filter(isRetired);
    expect(retired.every((c) => c.viewerChoice === "none")).toBe(true);
    const next = swap(lineup, realLibrary(), StarterCatalog);
    const byId = new Map(next.channels.map((c) => [c.id.value, c] as const));
    for (const old of retired) {
      const now = byId.get(old.id.value) as LineupChannel;
      expect(now.source.kind).toBe("custom");
      // Its number stays retired, never reused.
      expect(channelNumber(now)).toBe(channelNumber(old));
      // On today, so a playing show is not cut: it leaves at the boundary.
      expect({
        id: old.id.value,
        state: now.state,
        leaves: now.leavesAtMs,
      }).toEqual({
        id: old.id.value,
        state: "on",
        leaves: boundary,
      });
    }
    const after = rolled(next, boundary);
    for (const old of retired) {
      expect(
        (
          after.channels.find(
            (c) => c.id.value === old.id.value,
          ) as LineupChannel
        ).state,
      ).toBe("shelf");
    }
    expect(after.channels.filter((c) => c.state === "on").some(isRetired)).toBe(
      false,
    );
    const numbers = after.channels
      .map((c) => channelNumber(c))
      .filter((n): n is number => n !== null);
    expect(new Set(numbers).size).toBe(numbers.length);
    for (const r of retired) {
      const n = channelNumber(r);
      expect(
        after.channels.some(
          (c) => c.id.value !== r.id.value && channelNumber(c) === n,
        ),
      ).toBe(false);
    }
  });

  // Not in Fire's test: the leave path does not touch the kid hold. A retired kid-key starter that becomes a leaving custom channel
  // is still a kid channel by its key, kids-only, and capped at PG (#1044, #1052).
  it("a retired kid starter that leaves is still kids-only and PG by its key", () => {
    const next = swap(retiredBefore(), realLibrary(), StarterCatalog);
    const kidKeys = [...StarterCatalog.retiredKeys].filter((k) =>
      StarterCatalog.EVER_KID_SAFE_KEYS.has(k),
    );
    expect(kidKeys.length).toBeGreaterThan(0);
    for (const key of kidKeys) {
      const now = channelOf(next, key);
      expect({ key, leaves: now.leavesAtMs, kind: now.source.kind }).toEqual({
        key,
        leaves: boundary,
        kind: "custom",
      });
      expect({ key, kid: isKidChannel(now) }).toEqual({ key, kid: true });
      expect(basePolicyOf(now)).toEqual(POOL_KIDS_ONLY);
      expect(withinLimit(new Ceilings(StarterCatalog).of(now), "PG")).toBe(
        true,
      );
    }
  });

  it("aViewerChosenRetiredStarterStaysOnAsCustom", () => {
    const lineup = withChannel(retiredBefore(), "tall-tales-club", (c) =>
      copyChannel(c, { viewerChoice: "touched" }),
    );
    const next = swap(lineup, realLibrary(), StarterCatalog);
    const now = channelOf(next, "tall-tales-club");
    expect(now.source.kind).toBe("custom");
    expect(now.state).toBe("on");
    expect(now.leavesAtMs).toBeNull();
    expect(channelOf(rolled(next, boundary), "tall-tales-club").state).toBe(
      "on",
    );
  });

  it("anEditedRetiredStarterStaysOnAsCustom", () => {
    const lineup = withChannel(retiredBefore(), "tall-tales-club", (c) =>
      copyChannel(c, {
        source: starterSource({ ...starterOf(c), edited: true }),
      }),
    );
    const now = channelOf(
      swap(lineup, realLibrary(), StarterCatalog),
      "tall-tales-club",
    );
    expect(now.state).toBe("on");
    expect(now.leavesAtMs).toBeNull();
  });

  it("aRetiredStarterThatWasOffStaysOff", () => {
    const lineup = withChannel(retiredBefore(), "tall-tales-club", (c) =>
      copyChannel(c, { state: "shelf" }),
    );
    const now = channelOf(
      swap(lineup, realLibrary(), StarterCatalog),
      "tall-tales-club",
    );
    expect(now.state).toBe("shelf");
    expect(now.leavesAtMs).toBeNull();
  });

  // Known limit: a file from before version 3 has its choices inferred, which marks an on-air retired starter touched, so it keeps
  // converting on (safe: nothing is shelved that might have been chosen).
  it("aPreVersion3RetiredStarterIsInferredTouchedAndStaysOn", () => {
    const lineup = createLineup({
      ...retiredBefore(),
      viewerChoicesKnown: false,
    });
    const now = channelOf(
      swap(lineup, realLibrary(), StarterCatalog),
      "tall-tales-club",
    );
    expect(now.source.kind).toBe("custom");
    expect(now.state).toBe("on");
    expect(now.leavesAtMs).toBeNull();
  });

  // Not in Fire's test: a leaving time the planner already set is kept, not moved to a later boundary; a plan at the same boundary
  // again changes nothing.
  it("a plan again before the boundary keeps the same leave time", () => {
    const lineup = retiredBefore();
    const next = swap(lineup, realLibrary(), StarterCatalog);
    const again = swap(next, realLibrary(), StarterCatalog);
    for (const c of next.channels.filter(isRetired)) {
      expect(
        (again.channels.find((x) => x.id.value === c.id.value) as LineupChannel)
          .leavesAtMs,
      ).toBe(boundary);
    }
  });
});
