// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../../model/channelId";
import { NO_EXTRAS } from "../../../rules/types";
import {
  NO_NAMES,
  SERVER,
  USER,
  copyRecipe,
  recipeOf,
  testCatalog,
} from "../../../testing/catalogFixtures";
import { rules } from "../../../testing/curationFixtures";
import {
  DAY_MS,
  QUALIFYING_ITEMS,
  channelOf,
  copyChannel,
  libraryOf,
} from "../../../testing/plannerFixtures";
import {
  channelNumber,
  createLineupChannel,
  customSource,
  LineupIds,
  type ChannelState,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupDefaults } from "../lineupDefaults";
import { LineupPlanner } from "../lineupPlanner";
import { BAND_NUMBERS, type Recipe, type StarterCatalogView } from "../recipe";
import type { Theme } from "../theme";

// Ported from LineupPlannerKeptTest.kt: a first choice made around kept channels (a reset keeps the viewer's own):
// spec 22, rulings 23 and 24.

const five: readonly (readonly [string, number])[] = [
  ["alpha", 110],
  ["bravo", 120],
  ["charlie", 210],
  ["delta", 310],
  ["echo", 410],
];
const catalog = testCatalog([
  ...five.map(([k, n]) => recipeOf(k, n)),
  recipeOf("tots", 10),
]);

function fillsOf(c: StarterCatalogView): Map<string, number> {
  return new Map(c.recipes.map((r) => [r.key, QUALIFYING_ITEMS] as const));
}

function range(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

function keyed(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `r${String(i).padStart(2, "0")}`);
}

function kept(
  name: string,
  number: number | null,
  state: ChannelState = "on",
): LineupChannel {
  return createLineupChannel({
    id: channelId(`custom:${name}`),
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state,
    source: customSource({
      ...rules([{ kind: "genre", name: "drama", extras: NO_EXTRAS }]),
      name,
      seed: 7n,
    }),
    onSinceMs: 5n,
  });
}

function plan(
  keptChannels: readonly LineupChannel[],
  c: StarterCatalogView = catalog,
  fills: ReadonlyMap<string, number> = fillsOf(catalog),
): Lineup {
  return LineupPlanner.plan(
    null,
    SERVER,
    USER,
    0,
    libraryOf(fills),
    NO_NAMES,
    1_000n,
    1_000n + DAY_MS,
    { catalog: c, kept: keptChannels },
  );
}

function numberOfId(lineup: Lineup, id: string): number | null {
  const found = lineup.channels.find((c) => c.id.value === id);
  if (found === undefined) throw new Error("no such channel");
  return channelNumber(found);
}

describe("LineupPlanner kept channels", () => {
  it("thePlannerCountsKeptNumbersAsTaken", () => {
    const mine = kept("mine", 110);

    const lineup = plan([mine]);

    // "kept as it was"
    expect(lineup.channels).toContainEqual(mine);
    expect(numberOfId(lineup, mine.id.value)).toBe(110);
    // alpha's default is held by a kept channel: it takes the first number free in its own band, 100.
    const alpha = channelOf(lineup, "alpha");
    expect(channelNumber(alpha)).toBe(100);
    expect(alpha.state).toBe("on");
    const numbers = lineup.channels
      .map((c) => channelNumber(c))
      .filter((n): n is number => n !== null);
    expect(new Set(numbers).size).toBe(lineup.channels.length);
    // The others keep their defaults.
    expect(channelNumber(channelOf(lineup, "bravo"))).toBe(120);
  });

  it("aStarterGivesWayToTheFirstNumberFreeInItsOwnBandNotAnotherStartersDefault", () => {
    // 100 is free, but a starter whose default is 100 would be displaced by taking it.
    const crowded = testCatalog([...catalog.recipes, recipeOf("zulu", 100)]);

    const lineup = plan([kept("mine", 110)], crowded, fillsOf(crowded));

    expect(channelNumber(channelOf(lineup, "zulu"))).toBe(100);
    expect(channelNumber(channelOf(lineup, "alpha"))).toBe(101);
  });

  it("aStarterWhoseBandIsFullIsShelved", () => {
    const band = range(
      BAND_NUMBERS.general.first,
      BAND_NUMBERS.general.last,
    ).map((n) => kept(`g${n}`, n));
    // Enough recipes elsewhere to finalise without the two whose band is full.
    const wider = testCatalog([
      ...catalog.recipes,
      recipeOf("foxtrot", 220),
      recipeOf("golf", 230),
    ]);

    const lineup = plan(band, wider, fillsOf(wider));

    const alpha = channelOf(lineup, "alpha");
    expect(alpha.state).toBe("shelf");
    expect(channelNumber(alpha)).toBeNull();
    expect(band.every((b) => lineup.channels.some((c) => c === b))).toBe(true);
    // A leftovers channel is always on: it takes any free number it may use, never the shelf.
    const odds = channelOf(lineup, "odds");
    expect(odds.state).toBe("on");
    expect(channelNumber(odds)).toBe(200);
  });

  it("theKidsLeftoversChannelStaysInTheKidsBandWhenItsDefaultIsHeld", () => {
    const taken = kept("mine", 99);

    const lineup = plan([taken]);

    const kidsOdds = channelOf(lineup, "kids-odds");
    expect(kidsOdds.state).toBe("on");
    const number = channelNumber(kidsOdds);
    // `number was ${number}`
    expect(number).not.toBeNull();
    const n = number as number;
    expect(
      n >= BAND_NUMBERS.kids.first &&
        n <= BAND_NUMBERS.kids.last &&
        n !== 99 &&
        n !== 10,
    ).toBe(true);
  });

  it("aKidsLeftoversChannelWithTheKidsBandFullHasNoNumberToTake", () => {
    const band = range(BAND_NUMBERS.kids.first, BAND_NUMBERS.kids.last).map(
      (n) => kept(`k${n}`, n),
    );

    const lineup = plan(band);

    const kidsOdds = channelOf(lineup, "kids-odds");
    expect(channelNumber(kidsOdds)).toBeNull();
    expect(kidsOdds.state).toBe("shelf");
  });

  it("aKidsKeptChannelStaysInTheKidsBand", () => {
    const mine = kept("mine", 10);

    const lineup = plan([mine]);

    expect(numberOfId(lineup, mine.id.value)).toBe(10);
    const tots = channelNumber(channelOf(lineup, "tots"));
    // `tots moved within the Kids band: ${tots}`
    expect(
      tots !== null &&
        tots >= BAND_NUMBERS.kids.first &&
        tots <= BAND_NUMBERS.kids.last &&
        tots !== 10,
    ).toBe(true);
  });

  it("withARankedCatalogKeptOnChannelsCountTowardTheCapAndTheBestRankedStartersStayOn", () => {
    const keys = keyed(60);
    const many = testCatalog(keys.map((k, i) => recipeOf(k, 200 + i)));
    const mine = range(0, 39).map((i) => kept(`m${i}`, 600 + i));
    // The later the key, the more it fills, so the best-ranked starters are the last eight.
    const fill = new Map(
      keys.map((k, i) => [k, QUALIFYING_ITEMS + i] as const),
    );

    const lineup = plan(mine, many, fill);

    const on = lineup.channels.filter((c) => c.state === "on");
    expect(on.length).toBe(LineupDefaults.CAP);
    expect(
      mine.every((m) =>
        lineup.channels.some((c) => c === m && c.state === "on"),
      ),
    ).toBe(true);
    // 2 leftovers + 40 kept leave room for 8 starters.
    const starters = on
      .filter((c) => c.source.kind === "starter")
      .map((c) => c.id.value.slice(c.id.value.indexOf(":") + 1));
    expect(new Set(starters)).toEqual(new Set(keys.slice(-8)));
  });

  it("withARankedCatalogTheLeftoversChannelsAreExemptFromTheCapAndKeptChannelsAreNeverShelved", () => {
    const keys = keyed(60);
    const many = testCatalog(keys.map((k, i) => recipeOf(k, 200 + i)));
    const mine = range(0, 49).map((i) => kept(`m${i}`, 600 + i));

    const lineup = plan(
      mine,
      many,
      new Map(keys.map((k) => [k, QUALIFYING_ITEMS] as const)),
    );

    // "kept all On"
    expect(
      mine.every((m) =>
        lineup.channels.some((c) => c === m && c.state === "on"),
      ),
    ).toBe(true);
    expect(
      lineup.channels.filter(
        (c) => c.state === "on" && c.source.kind === "starter",
      ).length,
    ).toBe(0);
    expect(channelOf(lineup, "kids-odds").state).toBe("on");
    expect(channelOf(lineup, "odds").state).toBe("on");
    expect(lineup.channels.filter((c) => c.state === "on").length).toBe(
      LineupDefaults.CAP + 2,
    );
  });

  it("withARankedCatalogKeptOffChannelsDoNotCount", () => {
    const mine = range(0, 9).map((i) => kept(`m${i}`, 600 + i, "userHidden"));
    const keys = keyed(60);
    const many = testCatalog(keys.map((k, i) => recipeOf(k, 200 + i)));

    const lineup = plan(
      mine,
      many,
      new Map(keys.map((k) => [k, QUALIFYING_ITEMS] as const)),
    );

    expect(lineup.channels.filter((c) => c.state === "on").length).toBe(
      LineupDefaults.CAP,
    );
    expect(mine.every((m) => lineup.channels.some((c) => c === m))).toBe(true);
  });

  it("belowTheThresholdTheLineupHoldsOnlyTheKeptChannels", () => {
    const mine = kept("mine", 600);

    const lineup = plan([mine], catalog, new Map());

    expect(lineup.finalised).toBe(false);
    expect(lineup.channels).toEqual([mine]);
  });

  it("aStarterWhoseIdIsKeptIsNotPlannedTwice", () => {
    const retired = copyChannel(kept("x", 600), {
      id: LineupIds.starter("alpha"),
    });

    const lineup = plan([retired]);

    expect(
      lineup.channels.filter((c) => c.id.value === "starter:alpha").length,
    ).toBe(1);
    expect(lineup.channels).toContainEqual(retired);
  });

  function selecting(keys: readonly string[]): StarterCatalogView {
    const theme: Theme = {
      anchors: [],
      themeStudios: [],
      format: null,
      animeOnly: false,
    };
    const themed: Recipe[] = keys.map((k, i) =>
      copyRecipe(recipeOf(k, 200 + i), { ordering: "curated", theme }),
    );
    return testCatalog(themed, { selectsByIdentity: true });
  }

  // The seat rule (#785), a catalog that selects by identity: the kept channels and the leftovers sit on top and cost the
  // planner no place, so a reset keeps its 48 picks whatever it keeps. (A ranked catalog keeps the cap of 50 with
  // everything counted: the tests above.)
  it("withASelectingCatalogKeptChannelsCostThePlannerNoPlace", () => {
    const keys = keyed(60);
    const mine = range(0, 39).map((i) => kept(`m${i}`, 600 + i));

    const lineup = plan(
      mine,
      selecting(keys),
      new Map(keys.map((k) => [k, QUALIFYING_ITEMS] as const)),
    );

    const on = lineup.channels.filter((c) => c.state === "on");
    expect(on.length).toBe(LineupDefaults.PLANNER_PICKS + 40 + 2);
    expect(
      mine.every((m) =>
        lineup.channels.some((c) => c === m && c.state === "on"),
      ),
    ).toBe(true);
    expect(on.filter((c) => c.source.kind === "starter").length).toBe(
      LineupDefaults.PLANNER_PICKS,
    );
  });

  it("withASelectingCatalogEvenFiftyKeptChannelsLeaveEveryPlannerPick", () => {
    const keys = keyed(60);
    const mine = range(0, 49).map((i) => kept(`m${i}`, 600 + i));

    const lineup = plan(
      mine,
      selecting(keys),
      new Map(keys.map((k) => [k, QUALIFYING_ITEMS] as const)),
    );

    // "kept all On"
    expect(
      mine.every((m) =>
        lineup.channels.some((c) => c === m && c.state === "on"),
      ),
    ).toBe(true);
    const picked = new Set(
      lineup.channels
        .filter((c) => c.state === "on" && c.source.kind === "starter")
        .map((c) => c.id.value.slice(c.id.value.indexOf(":") + 1)),
    );
    expect(picked).toEqual(
      new Set(keys.slice(0, LineupDefaults.PLANNER_PICKS)),
    );
    expect(lineup.channels.filter((c) => c.state === "on").length).toBe(
      LineupDefaults.PLANNER_PICKS + 50 + 2,
    );
  });
});
