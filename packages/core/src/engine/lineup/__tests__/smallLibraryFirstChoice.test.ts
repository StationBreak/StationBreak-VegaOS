// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId, RuleItem, RuleSnapshot } from "../../../model/types";
import { LIB, idOf, series, snapshot } from "../../../testing/snapshots";
import {
  DAY_MS,
  channelOf,
  nextDayStart,
  onKeys,
  planOf,
  starterOf,
} from "../../../testing/plannerFixtures";
import { channelNumber, type Lineup } from "../lineup";
import { StarterCatalog } from "../starterCatalog";
import { bandOf } from "../recipe";

// Ported from SmallLibraryFirstChoiceTest.kt (a JVM test in the reference, Fire #1246 / #1250): a small library (76 films and
// 23 episodes of one series, every title invented) fills only a few recipes. The first choice still finalises, with what
// qualifies and the Odds & Ends switched on, so first setup never ends on an empty guide; a library that grows later is
// curated again at the boundary. The real starter catalog, not a test one: this is the case that failed on the device.
// Not ported: `aLibraryWithNoItemsYetStillWaits` is covered by `aLibraryWithNoItemsYetIsNotFinalised` in lineupPlanner.test.ts.

const MINUTE_MS = 60_000n;

let next = 0x40000;

function item(
  name: string,
  year: number,
  minutes: number,
  rating: string,
  genres: readonly string[],
  kind: "Movie" | "Episode",
  seriesId: CanonicalId | null,
): RuleItem {
  return {
    item: {
      id: idOf(next++),
      kind,
      runtimeMs: BigInt(minutes) * MINUTE_MS,
      createdAtMs: 0n,
      deletedAtMs: null,
      premiereDate: null,
      productionYear: year,
      seriesId,
      seasonNumber: seriesId === null ? null : 1,
      episodeNumber: null,
    },
    libraryId: LIB,
    seasonId: null,
    officialRating: rating,
    genres,
    tags: [],
    studios: [],
    name,
  };
}

const film = (
  name: string,
  year: number,
  minutes: number,
  rating: string,
  genre: string,
): RuleItem => item(name, year, minutes, rating, [genre], "Movie", null);

const show = idOf(0x3ffff);

// A year from 1970 to 2029, a decade a step, so no decade recipe fills from the newer films alone.
const spread = (n: number): number => 1970 + (n % 6) * 10 + (n % 10);

const many = <T>(count: number, make: (i: number) => T): T[] =>
  Array.from({ length: count }, (_, i) => make(i));

// Invented titles throughout, of the shape of a public-domain demo server: mostly old films, few genres deep.
function smallLibrary(extraAction = 0): RuleSnapshot {
  next = 0x40000;
  const films = [
    ...many(20, (i) =>
      film(`Paper Lanterns ${i + 1}`, 1931 + (i % 18), 82, "Approved", "Drama"),
    ),
    ...many(16, (i) =>
      film(`Sunday Hat ${i + 1}`, 1952 + (i % 16), 88, "Approved", "Comedy"),
    ),
    ...many(12, (i) =>
      film(`Back Alley Ledger ${i + 1}`, spread(i), 84, "R", "Crime"),
    ),
    ...many(8, (i) =>
      film(`Trench Lamp ${i + 1}`, spread(i + 3), 96, "R", "War"),
    ),
    ...many(10 + extraAction, (i) =>
      film(`Iron Bridge ${i + 1}`, spread(i + 1), 68, "PG-13", "Action"),
    ),
    ...many(9, (i) =>
      film(`Porch Swing ${i + 1}`, spread(i + 2), 56, "PG-13", "Romance"),
    ),
    film("The Wobbly Kite", 2011, 15, "G", "Comedy"),
  ];
  const episodes = many(23, (i) =>
    item(
      `Hollow Creek ${i + 1}`,
      1958,
      25,
      "TV-G",
      ["Comedy"],
      "Episode",
      show,
    ),
  );
  return snapshot({
    items: [...films, ...episodes],
    series: [series(show, { rating: "TV-G", genres: ["Comedy"] })],
  });
}

const noon = DAY_MS * 400n + DAY_MS / 2n;
const boundary = nextDayStart(noon);

const first = (library: RuleSnapshot = smallLibrary()): Lineup =>
  planOf(null, library, StarterCatalog, { nowMs: noon, boundaryMs: boundary });

const onStarters = (lineup: Lineup) =>
  lineup.channels.filter(
    (c) => c.state === "on" && c.source.kind === "starter",
  );

describe("a small library's first choice", () => {
  it("theFirstChoiceOfASmallLibraryFinalisesWithChannelsOn", () => {
    const lineup = first();
    const starters = onStarters(lineup);
    // `the first choice finalises (starters on: ${starters.length})`
    expect(lineup.finalised).toBe(true);
    // "a few recipes qualify": Fire's `starters.size in 1 until PLENTY` (fewer than five). Under catalog 13 this library filled
    // exactly five starters (the old threshold) and the bound could not be ported; since catalog 20 (Prestige no longer takes
    // every drama on the Drama genre, #1033) it fills four, so the bound holds and the set is pinned as well.
    expect(starters.length).toBeGreaterThanOrEqual(1);
    expect(starters.length).toBeLessThan(5);
    expect(starters.map((c) => starterOf(c).recipeKey).sort()).toEqual([
      "cold-case-cable",
      "front-lines",
      "rabbit-ears",
      "silver-screen",
    ]);
    const leftovers = StarterCatalog.leftovers.map((l) => l.key);
    // "every Odds & Ends channel is on"
    const on = onKeys(lineup);
    expect(leftovers.every((k) => on.has(k))).toBe(true);
  });

  it("theBandsHoldOnASmallLibrary", () => {
    const lineup = first();
    for (const channel of onStarters(lineup)) {
      const recipe = StarterCatalog.recipes.find(
        (r) => r.key === starterOf(channel).recipeKey,
      );
      expect(recipe).toBeDefined();
      // "is in its band"
      expect(bandOf(channelNumber(channel) as number)).toBe(recipe?.band);
    }
    // "the grown-up leftovers stay at 199"
    expect(channelNumber(channelOf(lineup, "odds-and-ends"))).toBe(199);
  });

  it("aSmallLibraryThatGrowsIsCuratedAgainFromTheBoundary", () => {
    const lineup = first();
    // "Big Rumble is a near miss at first"
    expect(onKeys(lineup).has("big-rumble")).toBe(false);

    const grown = planOf(lineup, smallLibrary(20), StarterCatalog, {
      nowMs: noon + 1n,
      boundaryMs: boundary,
    });
    const rumble = channelOf(grown, "big-rumble");
    // "the selection picks it once it fills"
    expect(rumble.state).toBe("on");
    // "from the boundary, so today's schedule does not change"
    expect(rumble.onSinceMs).toBe(boundary);
  });
});
