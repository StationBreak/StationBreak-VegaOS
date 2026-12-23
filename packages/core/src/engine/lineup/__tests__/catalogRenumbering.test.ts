// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../../model/channelId";
import {
  recipeOf,
  SERVER,
  testCatalog,
  USER,
} from "../../../testing/catalogFixtures";
import { rules, sourceGenre } from "../../../testing/curationFixtures";
import {
  copyChannel,
  libraryOf,
  planOf,
} from "../../../testing/plannerFixtures";
import { Ceilings } from "../channelDays";
import { ChannelFloors } from "../channelFloors";
import { FloorMigration } from "../floorMigration";
import {
  applyCatalogRenumbering,
  pendingRenumbering,
} from "../catalogRenumbering";
import { Src, rules as snapshotRules } from "../../../testing/snapshots";
import { basePolicyOf, isKidChannel } from "../kidStatus";
import {
  channelNumber,
  createLineup,
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  starterSource,
  type ChannelState,
  type LineupChannel,
} from "../lineup";
import { BAND_NUMBERS, type Band } from "../recipe";
import { StarterCatalog } from "../starterCatalog";
import { POOL_GROWN_UP, POOL_KIDS_ONLY } from "../../poolPolicy";

// Ported from CatalogRenumberingTest.kt (reference 94c4c413; issue #222, the "8b" step of #94): an installed lineup takes
// the numbers of a newer catalog (catalog 8, the young bands, #1002; catalog 12, the seasonal band, #592; catalog 13,
// Oddly Funny, #1000) without sharing a live number. The names are the reference's, so the tie is greppable; the last
// describe is the port's own (the planner hook, and the kid status of a custom channel that moved).

const someRules = rules([sourceGenre("drama")]);

// The numbers the Kids band and the leftovers had before catalog 8.
const oldNumbers: ReadonlyMap<string, number> = new Map([
  ["little-farm", 4],
  ["sing-along-station", 8],
  ["once-upon", 12],
  ["saturday-morning", 16],
  ["backyard-fort", 20],
  ["critter-channel", 24],
  ["robot-factory", 28],
  ["hey-science", 32],
  ["rainy-day-matinee", 36],
  ["little-spirits", 40],
  ["lights-out", 44],
  ["pocket-heroes", 48],
  ["flipbook", 52],
  ["snowglobe", 56],
  ["giggle-garage", 60],
  ["wheels-and-whistles", 64],
  ["small-sleuths", 68],
  ["tall-tales-club", 72],
  ["spooky-sleepover", 76],
  ["tiny-chefs", 80],
]);

function starter(
  key: string,
  number: number | null,
  override: number | null = null,
  state: ChannelState = "on",
): LineupChannel {
  return createLineupChannel({
    id: LineupIds.starter(key),
    defaultNumber: number,
    numberOverride: override,
    nameOverride: null,
    state,
    source: starterSource({ recipeKey: key, edited: false, rules: someRules }),
    onSinceMs: 5n,
  });
}

function leftovers(
  key: string,
  number: number,
  rating: string | null,
): LineupChannel {
  return createLineupChannel({
    id: LineupIds.leftovers(key),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: leftoversSource({ recipeKey: key, maxRating: rating }),
    onSinceMs: 5n,
  });
}

function custom(name: string, number: number, override = false): LineupChannel {
  return createLineupChannel({
    id: channelId(`custom:${name}`),
    defaultNumber: override ? null : number,
    numberOverride: override ? number : null,
    nameOverride: null,
    state: "on",
    source: customSource(someRules),
    onSinceMs: 5n,
  });
}

function installed(...extra: LineupChannel[]): LineupChannel[] {
  return [
    ...[...oldNumbers].map(([key, number]) => starter(key, number)),
    leftovers("kids-odds-and-ends", 99, "PG"),
    leftovers("odds-and-ends", 199, null),
    ...extra,
  ];
}

function withCritterOverride(number: number): LineupChannel[] {
  return installed().map((c) =>
    c.id.value === LineupIds.starter("critter-channel").value
      ? copyChannel(c, { numberOverride: number })
      : c,
  );
}

const move = (channels: readonly LineupChannel[]): LineupChannel[] => [
  ...applyCatalogRenumbering(channels, 7, StarterCatalog),
];

const byId = (
  channels: readonly LineupChannel[],
  id: ChannelId,
): LineupChannel => {
  const found = channels.find((c) => c.id.value === id.value);
  if (found === undefined) throw new Error(`no channel ${id.value}`);
  return found;
};

const numberOf = (channels: readonly LineupChannel[], key: string) => {
  const found = channels.find((c) => c.id.value.endsWith(`:${key}`));
  if (found === undefined) throw new Error(`no channel ${key}`);
  return channelNumber(found);
};

const bandNumbers = (band: Band): number[] => {
  const { first, last } = BAND_NUMBERS[band];
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
};

function assertNoSharedNumber(channels: readonly LineupChannel[]): void {
  const numbers = channels.flatMap((c) => {
    const n = channelNumber(c);
    return n === null ? [] : [n];
  });
  const shared = numbers.filter((n, i) => numbers.indexOf(n) !== i);
  expect({ shared }).toEqual({ shared: [] });
}

describe("CatalogRenumbering", () => {
  it("everyInstalledChannelTakesTheNewNumberAndNoNumberIsShared", () => {
    const after = move(installed());
    for (const recipe of StarterCatalog.recipes.filter((r) =>
      oldNumbers.has(r.key),
    )) {
      expect({ key: recipe.key, number: numberOf(after, recipe.key) }).toEqual({
        key: recipe.key,
        number: recipe.number,
      });
    }
    expect(numberOf(after, "kids-odds-and-ends")).toBe(33);
    expect(numberOf(after, "odds-and-ends")).toBe(199);
    assertNoSharedNumber(after);
    // The chain (Saturday Morning 16 to 6, Pocket Heroes 48 to 16) lands on each other's old numbers.
    expect(numberOf(after, "saturday-morning")).toBe(6);
    expect(numberOf(after, "pocket-heroes")).toBe(16);
  });

  it("aKidsChannelKeepsItsStateAndIdentity", () => {
    const before = installed();
    const after = move(before);
    expect(after.map((c) => c.id.value)).toEqual(before.map((c) => c.id.value));
    expect(after.map((c) => c.state)).toEqual(before.map((c) => c.state));
    expect(after.map((c) => c.source)).toEqual(before.map((c) => c.source));
  });

  it("aViewerNumberOnAWantedNumberSendsTheStarterToTheFirstFreeOneInItsBand", () => {
    // A viewer's custom kids channel sits on 6, which Saturday Morning wants now.
    const after = move(installed(custom("mine", 6)));
    expect(channelNumber(byId(after, channelId("custom:mine")))).toBe(6);
    const saturday = numberOf(after, "saturday-morning");
    expect(saturday).not.toBeNull();
    expect(bandNumbers("kids")).toContain(saturday);
    expect(saturday).not.toBe(6);
    assertNoSharedNumber(after);
    // The first free number in the band that no catalog channel has as its default.
    expect(saturday).toBe(1);
  });

  it("aViewersOwnNumberOnAStarterStays", () => {
    const after = move(withCritterOverride(31));
    const critter = byId(after, LineupIds.starter("critter-channel"));
    expect(channelNumber(critter)).toBe(31);
    expect(critter.defaultNumber).toBe(10);
    assertNoSharedNumber(after);
  });

  it("anOverrideThatIsTheNewDefaultBecomesTheDefault", () => {
    const critter = byId(
      move(withCritterOverride(10)),
      LineupIds.starter("critter-channel"),
    );
    expect(critter.defaultNumber).toBe(10);
    expect(critter.numberOverride).toBeNull();
  });

  it("aCustomKidsChannelAbove33MovesIntoTheKidsBandAndOthersStay", () => {
    const after = move(
      installed(
        custom("old-kids", 50),
        custom("new-kids", 11),
        custom("grown", 650),
        custom("kids-override", 70, true),
      ),
    );
    const oldKids = channelNumber(byId(after, channelId("custom:old-kids")));
    expect(bandNumbers("kids")).toContain(oldKids);
    expect(channelNumber(byId(after, channelId("custom:new-kids")))).toBe(11);
    expect(channelNumber(byId(after, channelId("custom:grown")))).toBe(650);
    const override = channelNumber(
      byId(after, channelId("custom:kids-override")),
    );
    expect(bandNumbers("kids")).toContain(override);
    assertNoSharedNumber(after);
    // Every channel numbered in the Kids band that was a kid before is a kid now.
    for (const id of ["custom:old-kids", "custom:kids-override"]) {
      expect({ id, policy: basePolicyOf(byId(after, channelId(id))) }).toEqual({
        id,
        policy: POOL_KIDS_ONLY,
      });
    }
  });

  it("aStarterWithNoFreeNumberInItsBandGoesToTheShelf", () => {
    // Custom channels hold every Kids number but 4 (the default of Sing-Along Station, so not free either).
    const customs = bandNumbers("kids")
      .filter((n) => n !== 4)
      .map((n) => custom(`c${n}`, n));
    const after = move([starter("little-farm", 4), ...customs]);
    const farm = byId(after, LineupIds.starter("little-farm"));
    expect(channelNumber(farm)).toBeNull();
    expect(farm.state).toBe("shelf");
    assertNoSharedNumber(after);
  });

  it("aKidCustomThatCannotMoveKeepsItsNumberAndNoStarterTakesIt", () => {
    // Once Upon wants 36, where an old kid custom sits; the Kids band has no free number for that custom.
    const reserved = new Set([
      ...StarterCatalog.recipes.map((r) => r.number),
      ...StarterCatalog.leftovers.map((l) => l.number),
    ]);
    const fillers = bandNumbers("kids")
      .filter((n) => !reserved.has(n))
      .map((n) => custom(`f${n}`, n));
    const after = move([...installed(custom("old-kid", 36)), ...fillers]);
    expect(channelNumber(byId(after, channelId("custom:old-kid")))).toBe(36);
    expect(numberOf(after, "once-upon")).not.toBe(36);
    assertNoSharedNumber(after);
  });

  // A retired number is never reused (the first free number skips them too), so it is not a free one for a displaced starter.
  // Oddly Funny's move (catalog 13) is used: customs in the General band are not old kid customs, so they hold their numbers.
  it("aStarterThatCannotTakeItsNumberNeverFallsOnARetiredOne", () => {
    const reserved = new Set([
      ...StarterCatalog.recipes.map((r) => r.number),
      ...StarterCatalog.leftovers.map((l) => l.number),
      ...StarterCatalog.retiredNumbers,
    ]);
    expect(
      bandNumbers("general").some((n) => StarterCatalog.retiredNumbers.has(n)),
    ).toBe(true);
    // A custom holds Oddly Funny's wanted number (190) and every other number that is free; only the retired are left.
    const fillers = bandNumbers("general")
      .filter((n) => n === 190 || !reserved.has(n))
      .map((n) => custom(`f${n}`, n));
    const after = [
      ...applyCatalogRenumbering(
        [starter("satire-desk", 528), ...fillers],
        12,
        StarterCatalog,
      ),
    ];
    const moved = byId(after, LineupIds.starter("satire-desk"));
    expect(channelNumber(moved)).toBeNull();
    expect(moved.state).toBe("shelf");
    assertNoSharedNumber(after);
  });

  it("aLineupAlreadyOnCatalog8IsLeftAlone", () => {
    const before = installed(custom("old-kids", 50));
    expect(applyCatalogRenumbering(before, 8, StarterCatalog)).toEqual(before);
    // And so is a catalog from before the move.
    expect(
      applyCatalogRenumbering(
        before,
        6,
        testCatalog(StarterCatalog.recipes, { version: 7 }),
      ),
    ).toEqual(before);
  });

  it("theMovedKidsAndFamilyChannelsAreHeldAsTheyShouldBe", () => {
    const after = move(installed());
    // Kids stay kids-only; the four that left the Kids band are Family channels, still capped at PG.
    for (const key of ["little-farm", "saturday-morning", "small-sleuths"]) {
      expect({
        key,
        policy: basePolicyOf(byId(after, LineupIds.starter(key))),
      }).toEqual({
        key,
        policy: POOL_KIDS_ONLY,
      });
    }
    for (const key of StarterCatalog.KIDS_KEYS_NOW_FAMILY) {
      const channel = byId(after, LineupIds.starter(key));
      expect({ key, policy: basePolicyOf(channel) }).toEqual({
        key,
        policy: POOL_GROWN_UP,
      });
      expect(StarterCatalog.EVER_KID_SAFE_KEYS.has(key)).toBe(true);
    }
    const kidsOdds = byId(after, LineupIds.leftovers("kids-odds-and-ends"));
    expect(basePolicyOf(kidsOdds)).toBe(POOL_KIDS_ONLY);
  });

  // Catalogs 9 and 10 retire Lights Out, Tall Tales Club and Tiny Chefs (#995, #996). A stored copy, before the
  // planner turns it custom, is still a kids-only channel by key, whatever its number.
  it("aRetiredKidKeyKeepsItsKidHold", () => {
    for (const [key, number] of [
      ["lights-out", 44],
      ["tall-tales-club", 72],
      ["tiny-chefs", 80],
    ] as const) {
      expect({ key, policy: basePolicyOf(starter(key, number)) }).toEqual({
        key,
        policy: POOL_KIDS_ONLY,
      });
    }
  });

  // Catalog 12 (#592) moves Always December (182) and Jack-o'-Lantern Lounge (340) into the seasonal band.
  const atEleven = (...extra: LineupChannel[]): LineupChannel[] => [
    starter("snowglobe", 20),
    starter("spooky-sleepover", 45),
    starter("always-december", 182),
    starter("jack-o-lantern-lounge", 340, null, "shelf"),
    starter("prestige", 204),
    leftovers("odds-and-ends", 199, null),
    ...extra,
  ];

  const moveSeasonal = (
    channels: readonly LineupChannel[],
  ): LineupChannel[] => [
    ...applyCatalogRenumbering(channels, 11, StarterCatalog),
  ];

  it("theHolidayChannelsTakeTheSeasonalNumbersAndNothingElseMoves", () => {
    const before = atEleven();
    const after = moveSeasonal(before);
    expect(numberOf(after, "always-december")).toBe(900);
    expect(numberOf(after, "jack-o-lantern-lounge")).toBe(910);
    for (const key of [
      "snowglobe",
      "spooky-sleepover",
      "prestige",
      "odds-and-ends",
    ]) {
      expect({ key, n: numberOf(after, key) }).toEqual({
        key,
        n: numberOf(before, key),
      });
    }
    assertNoSharedNumber(after);
    // Identity, state and rules are kept: a shelved channel stays shelved, an on one stays on.
    expect(after.map((c) => c.id.value)).toEqual(before.map((c) => c.id.value));
    expect(after.map((c) => c.state)).toEqual(before.map((c) => c.state));
    expect(after.map((c) => c.source)).toEqual(before.map((c) => c.source));
    // Never reused: nothing is on the old numbers.
    expect(
      after.every((c) => channelNumber(c) !== 182 && channelNumber(c) !== 340),
    ).toBe(true);
  });

  it("aViewersOwnNumberOnAHolidayChannelStaysThroughTheMove", () => {
    const before = atEleven().map((c) =>
      c.id.value === LineupIds.starter("always-december").value
        ? copyChannel(c, { numberOverride: 640 })
        : c,
    );
    const december = byId(
      moveSeasonal(before),
      LineupIds.starter("always-december"),
    );
    expect(channelNumber(december)).toBe(640);
    expect(december.defaultNumber).toBe(900);
  });

  it("aViewerNumberOnASeasonalNumberSendsTheHolidayChannelToTheNextFreeOne", () => {
    const after = moveSeasonal(atEleven(custom("mine", 900, true)));
    expect(channelNumber(byId(after, channelId("custom:mine")))).toBe(900);
    const december = numberOf(after, "always-december");
    expect(bandNumbers("seasonal")).toContain(december);
    expect(december).not.toBe(900);
    expect(december).not.toBe(910);
    assertNoSharedNumber(after);
  });

  it("aLineupAlreadyOnCatalog12IsLeftAlone", () => {
    const seasonal = atEleven().map((c) => {
      switch (c.id.value) {
        case LineupIds.starter("always-december").value:
          return starter("always-december", 900);
        case LineupIds.starter("jack-o-lantern-lounge").value:
          return starter("jack-o-lantern-lounge", 910);
        default:
          return c;
      }
    });
    expect(applyCatalogRenumbering(seasonal, 12, StarterCatalog)).toEqual(
      seasonal,
    );
    // A moved lineup is stable: running the move again changes nothing.
    const once = moveSeasonal(atEleven());
    expect(moveSeasonal(once)).toEqual(once);
  });

  // Catalog 13 (#1000) moves Oddly Funny from 528 (Premium) to 190 (General).
  const atTwelve = (...extra: LineupChannel[]): LineupChannel[] => [
    starter("always-december", 900),
    starter("prestige", 204),
    starter("satire-desk", 528, null, "shelf"),
    leftovers("odds-and-ends", 199, null),
    ...extra,
  ];

  const moveOddlyFunny = (
    channels: readonly LineupChannel[],
  ): LineupChannel[] => [
    ...applyCatalogRenumbering(channels, 12, StarterCatalog),
  ];

  it("oddlyFunnyTakesItsGeneralNumberAndNothingElseMoves", () => {
    const before = atTwelve();
    const after = moveOddlyFunny(before);
    expect(numberOf(after, "satire-desk")).toBe(190);
    for (const key of ["always-december", "prestige", "odds-and-ends"]) {
      expect({ key, n: numberOf(after, key) }).toEqual({
        key,
        n: numberOf(before, key),
      });
    }
    assertNoSharedNumber(after);
    expect(after.map((c) => c.state)).toEqual(before.map((c) => c.state));
    expect(after.every((c) => channelNumber(c) !== 528)).toBe(true);
    expect(moveOddlyFunny(after)).toEqual(after);
    expect(applyCatalogRenumbering(before, 13, StarterCatalog)).toEqual(before);
  });

  it("aViewerNumberOnOddlyFunnysNumberSendsItToTheNextFreeGeneralOne", () => {
    const after = moveOddlyFunny(atTwelve(custom("mine", 190, true)));
    expect(channelNumber(byId(after, channelId("custom:mine")))).toBe(190);
    const oddly = numberOf(after, "satire-desk");
    expect(bandNumbers("general")).toContain(oddly);
    expect(oddly).not.toBe(190);
    expect(oddly).not.toBe(199);
    assertNoSharedNumber(after);
  });

  it("aViewersOwnNumberOnOddlyFunnyStaysThroughTheMove", () => {
    const oddlyId = LineupIds.starter("satire-desk");
    const before = atTwelve().map((c) =>
      c.id.value === oddlyId.value
        ? copyChannel(c, { numberOverride: 640 })
        : c,
    );
    const oddly = byId(
      moveOddlyFunny(before),
      LineupIds.starter("satire-desk"),
    );
    expect(channelNumber(oddly)).toBe(640);
    expect(oddly.defaultNumber).toBe(190);
  });
});

// The port's own (#222): the planner hook, and what a custom channel that moved is.
describe("CatalogRenumbering through the planner", () => {
  const kids = recipeOf("tots", 10);
  const plain = [kids, recipeOf("alpha", 110), recipeOf("bravo", 120)];
  const lineupAt = (version: number, channels: LineupChannel[]) =>
    createLineup({
      serverId: SERVER,
      userId: USER,
      catalogVersion: version,
      utcOffsetMinutes: 0,
      finalised: true,
      channels,
    });

  it("aV7LineupWithACustomChannelAt50StaysAKidChannelWithAPgCeilingAfterPlanningAtV8", () => {
    const channels = [
      starter("tots", 10),
      starter("alpha", 110),
      starter("bravo", 120),
      custom("old-kids", 50),
    ];
    const v7 = lineupAt(7, channels);
    const planned = planOf(
      v7,
      libraryOf(
        new Map([
          ["tots", 30],
          ["alpha", 30],
          ["bravo", 30],
        ]),
      ),
      testCatalog(plain, { version: 8 }),
    );
    expect(planned.catalogVersion).toBe(8);
    const moved = byId([...planned.channels], channelId("custom:old-kids"));
    // It moved into the Kids band, is a kid channel by its number, and is held to the kids tier (a PG ceiling).
    expect(bandNumbers("kids")).toContain(channelNumber(moved));
    expect(isKidChannel(moved)).toBe(true);
    expect(basePolicyOf(moved)).toBe(POOL_KIDS_ONLY);
    assertNoSharedNumber([...planned.channels]);
    // The move never changes an id: every channel that went in is still there under its id.
    for (const c of channels) {
      expect(planned.channels.some((n) => n.id.value === c.id.value)).toBe(
        true,
      );
    }
  });

  // #748: every lineup this app has stored was first planned at catalog 32 or later, so the move's two gaps for a kid custom
  // channel made before catalog 8 cannot be reached.
  it("a first plan is at catalog 8 or later even with collections unsynced", () => {
    const first = planOf(
      null,
      libraryOf(new Map([["tots", 30]]), { collectionsSynced: false }),
      StarterCatalog,
    );
    expect(first.catalogVersion).toBeGreaterThanOrEqual(
      StarterCatalog.YOUNG_BANDS_VERSION,
    );
  });

  // Opus review of PR 5a: a catalog that waits for the collection pass renumbers later, and the floor work must not touch an old
  // kids custom channel (a custom at 34 to 99 of a lineup from before catalog 8) in the meantime: with no ceiling at 50 it is
  // below its Adult floor, so it would be moved to 600 for good (never again in 1 to 33, and out of reach of the old-kids move).
  // Stricter than Fire, which has the same gap (CatalogRenumbering.kt `pending` lists only the moving starters).
  it("an old kids custom channel is left where it is while the catalog waits, then moves into the Kids band", () => {
    const fills = new Map([
      ["tots", 30],
      ["alpha", 30],
      ["bravo", 30],
    ]);
    const v7 = lineupAt(7, [
      starter("tots", 10),
      starter("alpha", 110),
      starter("bravo", 120),
      custom("old", 50),
    ]);
    const catalog = testCatalog(plain, { version: 8 });
    const old = channelId("custom:old");
    const waiting = planOf(
      v7,
      libraryOf(fills, { collectionsSynced: false }),
      catalog,
    );
    expect(waiting.catalogVersion).toBe(7);
    expect(channelNumber(byId([...waiting.channels], old))).toBe(50);
    expect(waiting.movedNotices).toEqual([]);
    const synced = planOf(
      waiting,
      libraryOf(fills, { collectionsSynced: true }),
      catalog,
    );
    expect(synced.catalogVersion).toBe(8);
    expect(bandNumbers("kids")).toContain(
      channelNumber(byId([...synced.channels], old)),
    );
    expect(synced.movedNotices).toEqual([]);
  });

  // Opus review of PR 5b: while the old kids custom waits for the catalog it is out of the floor work, so it must still be held to
  // PG by the day build (the port's old narrowing, kept for exactly this window); once the catalog is taken it is in 1 to 33.
  it("an old kids custom channel is held to PG while it waits and is a kid channel once the catalog is taken", () => {
    const fills = new Map([
      ["tots", 30],
      ["alpha", 30],
      ["bravo", 30],
    ]);
    const v7 = lineupAt(7, [
      starter("tots", 10),
      starter("alpha", 110),
      starter("bravo", 120),
      custom("old", 50),
    ]);
    const catalog = testCatalog(plain, { version: 8 });
    const old = channelId("custom:old");
    const waiting = planOf(
      v7,
      libraryOf(fills, { collectionsSynced: false }),
      catalog,
    );
    const waitingOld = byId([...waiting.channels], old);
    expect(waiting.catalogVersion).toBe(7);
    expect(channelNumber(waitingOld)).toBe(50);
    expect(new Ceilings(catalog, waiting.catalogVersion).of(waitingOld)).toBe(
      "PG",
    );
    const synced = planOf(
      waiting,
      libraryOf(fills, { collectionsSynced: true }),
      catalog,
    );
    const syncedOld = byId([...synced.channels], old);
    expect(bandNumbers("kids")).toContain(channelNumber(syncedOld));
    expect(isKidChannel(syncedOld)).toBe(true);
    expect(new Ceilings(catalog, synced.catalogVersion).of(syncedOld)).toBe(
      "PG",
    );
  });

  it("pendingRenumbering lists the old kids customs at the move to catalog 8, and none otherwise", () => {
    const catalog = testCatalog(plain, { version: 8 });
    const channels = [
      starter("tots", 10),
      custom("old", 50),
      custom("mine", 650),
      custom("edge", 99),
      custom("low", 34),
      custom("kid", 12),
    ];
    expect([...pendingRenumbering(channels, 7, catalog)].sort()).toEqual(
      expect.arrayContaining(["custom:old", "custom:edge", "custom:low"]),
    );
    for (const id of ["custom:mine", "custom:kid"]) {
      expect(pendingRenumbering(channels, 7, catalog).has(id)).toBe(false);
    }
    // A lineup already on catalog 8 has nothing pending, whatever it holds.
    expect([...pendingRenumbering(channels, 8, catalog)]).toEqual([]);
  });

  it("a catalog-11 lineup holding Always December at 182 has it at 900 after planning at the shipped catalog", () => {
    const channels = [
      starter("snowglobe", 20),
      starter("always-december", 182),
      leftovers("odds-and-ends", 199, null),
    ];
    const planned = planOf(
      lineupAt(11, channels),
      libraryOf(new Map([["drama", 30]])),
      StarterCatalog,
    );
    expect(planned.catalogVersion).toBe(StarterCatalog.VERSION);
    expect(numberOf([...planned.channels], "always-december")).toBe(900);
  });

  // The planner turns a starter whose recipe left the catalog into a custom channel (it keeps its `starter:<key>` ID): one
  // numbered 34 to 99 reads as a grown-up custom channel, so only the ceiling holds it (channelDays.ts, `isPgCapped`). This
  // is the path the guard test cannot see (no banned name appears in the app for it); it lands on the cap.
  it("a starter whose recipe left the catalog and turned custom at 34 to 99 is held to PG by its ceiling, and not outside that range", () => {
    const stored = snapshotRules([Src.genre("comedy")], { maxRating: "R" });
    const ghost = (key: string, number: number): LineupChannel =>
      createLineupChannel({
        id: LineupIds.starter(key),
        defaultNumber: number,
        numberOverride: null,
        nameOverride: null,
        state: "on",
        source: starterSource({ recipeKey: key, edited: false, rules: stored }),
        onSinceMs: 5n,
      });
    const catalog = testCatalog(plain, { version: 2 });
    const planned = planOf(
      lineupAt(1, [
        starter("tots", 10),
        ghost("ghost-a", 50),
        ghost("ghost-b", 150),
      ]),
      libraryOf(new Map([["tots", 30]])),
      catalog,
    );
    const ceilings = new Ceilings(catalog);
    for (const [key, ceiling] of [
      ["ghost-a", "PG"],
      ["ghost-b", "R"],
    ] as const) {
      const channel = byId([...planned.channels], LineupIds.starter(key));
      expect({ key, kind: channel.source.kind }).toEqual({
        key,
        kind: "custom",
      });
      expect({ key, ceiling: ceilings.of(channel) }).toEqual({ key, ceiling });
    }
    // The converted channel at 50 is no kid CHANNEL (it is not in the Kids band): only its ceiling is capped.
    expect(
      isKidChannel(byId([...planned.channels], LineupIds.starter("ghost-a"))),
    ).toBe(false);
  });

  it("the same planning of a lineup already on the catalog renumbers nothing", () => {
    const channels = [starter("tots", 10), custom("old-kids", 650)];
    const v8 = lineupAt(8, channels);
    const planned = planOf(
      v8,
      libraryOf(new Map([["tots", 30]])),
      testCatalog(plain, { version: 8 }),
    );
    expect(
      channelNumber(byId([...planned.channels], channelId("custom:old-kids"))),
    ).toBe(650);
  });

  // A custom channel with no ceiling at 50 is below its floor (Adult, 100) and the band-floor migration moves it up (#1097), on
  // any plan: that is the floors, not the renumbering (which is the same planning with nothing to move). It was left at 50 before
  // the migration was ported.
  it("a custom channel below its band floor is moved up by the floors on the same planning, not by the renumbering", () => {
    const planned = planOf(
      lineupAt(8, [starter("tots", 10), custom("low", 50)]),
      libraryOf(new Map([["tots", 30]])),
      testCatalog(plain, { version: 8 }),
    );
    expect(
      channelNumber(byId([...planned.channels], channelId("custom:low"))),
    ).toBe(600);
    expect(planned.movedNotices.map((n) => [n.id.value, n.from, n.to])).toEqual(
      [["custom:low", 50, 600]],
    );
  });
});

// Points from the data review of #263. Each pins what CatalogRenumbering.kt@94c4c413 does too ("same as the reference"): the
// port is faithful, so these say what the reference does and are not a divergence. Reference-side notes are in the PR.
describe("CatalogRenumbering: the same as the reference", () => {
  const kidsBandFullExcept = (free: readonly number[]): LineupChannel[] =>
    bandNumbers("kids")
      .filter((n) => !free.includes(n))
      .map((n) => custom(`f${n}`, n));

  // 1. A kid custom that cannot move is a plain custom channel here (the reference's own "known limit"): kid status is by
  //    number, so it loses the kids-only pool policy and airs its own ceiling. It is below its band floor (no ceiling: Adult, 100),
  //    so the floor migration then moves it out of the young bands (#1097); the port used to hold it to PG instead (#222).
  it("anOldKidCustomThatCannotMoveIsACustomChannelAiringItsOwnCeilingAndTheFloorsMoveItUp", () => {
    const reserved = new Set([
      ...StarterCatalog.recipes.map((r) => r.number),
      ...StarterCatalog.leftovers.map((l) => l.number),
    ]);
    const after = move([
      ...installed(custom("old-kid", 36)),
      ...bandNumbers("kids")
        .filter((n) => !reserved.has(n))
        .map((n) => custom(`f${n}`, n)),
    ]);
    const stuck = byId(after, channelId("custom:old-kid"));
    expect(channelNumber(stuck)).toBe(36);
    expect(isKidChannel(stuck)).toBe(false);
    expect(basePolicyOf(stuck).kind).toBe("custom");
    expect(new Ceilings(StarterCatalog).of(stuck)).toBeNull();
    expect(ChannelFloors.of(stuck, StarterCatalog)).toBe(100);
    const floored = FloorMigration.apply([stuck], StarterCatalog, 1n)
      .channels[0];
    expect(channelNumber(floored)).toBeGreaterThanOrEqual(100);
  });

  // 2. A starter or leftovers channel with no free number is shelved with no default and is never renumbered again (the
  //    reference's `differs` needs a non-null default). A kid LEFTOVERS channel is a kid channel by its KEY, not its number.
  it("aKidsLeftoversChannelWithNoFreeNumberIsShelvedAndStaysAKidChannelByItsKey", () => {
    // Every Kids number is held by a viewer's channel (none moves: they are in the Kids band already).
    const after = move([
      leftovers("kids-odds-and-ends", 99, "PG"),
      ...kidsBandFullExcept([]),
    ]);
    const odds = byId(after, LineupIds.leftovers("kids-odds-and-ends"));
    expect(channelNumber(odds)).toBeNull();
    expect(odds.state).toBe("shelf");
    expect(isKidChannel(odds)).toBe(true);
    expect(basePolicyOf(odds)).toBe(POOL_KIDS_ONLY);
    // Never renumbered again: its default is null, so a later move finds nothing to do.
    expect(move(after)).toEqual(after);
    expect(applyCatalogRenumbering(after, 7, StarterCatalog)).toEqual(after);
  });

  it("aShelvedStarterWithNoDefaultIsNeverRenumberedAgain", () => {
    const customs = bandNumbers("kids")
      .filter((n) => n !== 4)
      .map((n) => custom(`c${n}`, n));
    const first = move([starter("little-farm", 4), ...customs]);
    expect(
      channelNumber(byId(first, LineupIds.starter("little-farm"))),
    ).toBeNull();
    // The customs go away; the starter still has no default and is not renumbered.
    const second = applyCatalogRenumbering(
      first.filter((c) => c.source.kind !== "custom"),
      7,
      StarterCatalog,
    );
    expect(
      channelNumber(byId([...second], LineupIds.starter("little-farm"))),
    ).toBeNull();
  });

  // 3. `free` only asks the held numbers (the other channels') and the mover's own override: an override equal to the new
  //    default takes it as the default, even though another channel's HIDDEN default is the same number (a default under an
  //    override is not a live number, and numbers are unique only as shown).
  it("anOverrideEqualToTheNewDefaultTakesItEvenWhenAnotherChannelsHiddenDefaultIsThatNumber", () => {
    const hidden = createLineupChannel({
      id: channelId("custom:hidden"),
      defaultNumber: 10,
      numberOverride: 650,
      nameOverride: null,
      state: "on",
      source: customSource(someRules),
      onSinceMs: 5n,
    });
    const after = move([...withCritterOverride(10), hidden]);
    const critter = byId(after, LineupIds.starter("critter-channel"));
    expect(channelNumber(critter)).toBe(10);
    expect(critter.defaultNumber).toBe(10);
    expect(critter.numberOverride).toBeNull();
    // The other channel still shows at 650: no LIVE number is shared.
    expect(channelNumber(byId(after, channelId("custom:hidden")))).toBe(650);
    assertNoSharedNumber(after);
  });

  // 4. Old kid customs take first-free numbers in the order they are given, so their relative order can flip; a custom with
  //    an override rewrites only the override and leaves its (hidden) default where it was.
  it("oldKidCustomsTakeFirstFreeNumbersInInputOrderSoTheirOrderCanFlip", () => {
    const after = move(installed(custom("a", 70), custom("b", 40)));
    const a = channelNumber(byId(after, channelId("custom:a")));
    const b = channelNumber(byId(after, channelId("custom:b")));
    // Input order: "a" (was 70) first, so it gets the lower number although "b" (was 40) was below it.
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(a as number).toBeLessThan(b as number);
    assertNoSharedNumber(after);
  });

  it("aMovedOldKidCustomWithAnOverrideRewritesOnlyTheOverride", () => {
    const both = createLineupChannel({
      id: channelId("custom:both"),
      defaultNumber: 55,
      numberOverride: 70,
      nameOverride: null,
      state: "on",
      source: customSource(someRules),
      onSinceMs: 5n,
    });
    const after = move([...installed(), both]);
    const moved = byId(after, channelId("custom:both"));
    expect(bandNumbers("kids")).toContain(moved.numberOverride);
    // The hidden default stays in 34..99; the live number is the override, in the Kids band.
    expect(moved.defaultNumber).toBe(55);
    expect(isKidChannel(moved)).toBe(true);
  });
});

describe("CatalogRenumbering: boundaries, bands and idempotence", () => {
  it("theOldKidRangeIs34To99AndTheBandsAreContiguous", () => {
    expect(BAND_NUMBERS.kids.first).toBe(1);
    expect(BAND_NUMBERS.family.first).toBe(34);
    expect(BAND_NUMBERS.teen.last).toBe(99);
    expect(BAND_NUMBERS.kids.last + 1).toBe(BAND_NUMBERS.family.first);
    expect(BAND_NUMBERS.family.last + 1).toBe(BAND_NUMBERS.teen.first);
    expect(BAND_NUMBERS.teen.last + 1).toBe(BAND_NUMBERS.general.first);
  });

  it("aCustomChannelAt33StaysAt34And99MoveAt100Stays", () => {
    const only = (n: number) => move([custom("c", n)]);
    const numberAt = (n: number) =>
      channelNumber(byId(only(n), channelId("custom:c")));
    expect(numberAt(33)).toBe(33);
    expect(numberAt(34)).not.toBe(34);
    expect(bandNumbers("kids")).toContain(numberAt(34));
    expect(numberAt(99)).not.toBe(99);
    expect(bandNumbers("kids")).toContain(numberAt(99));
    expect(numberAt(100)).toBe(100);
    expect(numberAt(1)).toBe(1);
  });

  it("aCustomChannelWhoseDefaultIsInRangeButWhoseOverrideIsOutsideStaysWhereItShows", () => {
    const shows650 = createLineupChannel({
      id: channelId("custom:shows650"),
      defaultNumber: 50,
      numberOverride: 650,
      nameOverride: null,
      state: "on",
      source: customSource(someRules),
      onSinceMs: 5n,
    });
    const after = move([...installed(), shows650]);
    expect(byId(after, channelId("custom:shows650"))).toEqual(shows650);
  });

  it("theYoungBandsMoveIsIdempotentInTheFallbackShelfAndOldKidCases", () => {
    const reserved = new Set([
      ...StarterCatalog.recipes.map((r) => r.number),
      ...StarterCatalog.leftovers.map((l) => l.number),
    ]);
    const cases: Record<string, LineupChannel[]> = {
      plain: installed(),
      fallback: installed(custom("mine", 6)),
      oldKids: installed(
        custom("old-kids", 50),
        custom("kids-override", 70, true),
        custom("grown", 650),
      ),
      shelf: [
        starter("little-farm", 4),
        ...bandNumbers("kids")
          .filter((n) => n !== 4)
          .map((n) => custom(`c${n}`, n)),
      ],
      stuck: [
        ...installed(custom("old-kid", 36)),
        ...bandNumbers("kids")
          .filter((n) => !reserved.has(n))
          .map((n) => custom(`f${n}`, n)),
      ],
    };
    for (const [name, channels] of Object.entries(cases)) {
      const once = move(channels);
      expect({ name, same: move(once) }).toEqual({ name, same: once });
    }
  });

  // Gating: a lineup from before catalog 8 takes the young-bands move, which takes every recipe (the holiday channels and
  // Oddly Funny included); one from catalog 11 takes the seasonal and Oddly Funny moves only.
  it("aCatalogSevenLineupLandsTheHolidayChannelsAndOddlyFunnyOnTheCatalogNumbers", () => {
    const before = [
      ...installed(),
      starter("always-december", 182),
      starter("jack-o-lantern-lounge", 340, null, "shelf"),
      starter("satire-desk", 528, null, "shelf"),
      starter("prestige", 204),
    ];
    const after = [...applyCatalogRenumbering(before, 7, StarterCatalog)];
    expect(numberOf(after, "always-december")).toBe(900);
    expect(numberOf(after, "jack-o-lantern-lounge")).toBe(910);
    expect(numberOf(after, "satire-desk")).toBe(190);
    expect(numberOf(after, "prestige")).toBe(204);
    assertNoSharedNumber(after);
  });

  it("aCatalogElevenLineupTakesTheSeasonalAndOddlyFunnyMovesAndNothingElse", () => {
    const before = [
      starter("snowglobe", 20),
      starter("always-december", 182),
      starter("jack-o-lantern-lounge", 340, null, "shelf"),
      starter("satire-desk", 528, null, "shelf"),
      starter("prestige", 204),
      custom("old-kids", 50),
    ];
    const after = [...applyCatalogRenumbering(before, 11, StarterCatalog)];
    expect(numberOf(after, "always-december")).toBe(900);
    expect(numberOf(after, "jack-o-lantern-lounge")).toBe(910);
    expect(numberOf(after, "satire-desk")).toBe(190);
    // Nothing of the young-bands move: Snowglobe and the old kid custom stay.
    expect(numberOf(after, "snowglobe")).toBe(20);
    expect(channelNumber(byId(after, channelId("custom:old-kids")))).toBe(50);
    expect(numberOf(after, "prestige")).toBe(204);
  });
});
