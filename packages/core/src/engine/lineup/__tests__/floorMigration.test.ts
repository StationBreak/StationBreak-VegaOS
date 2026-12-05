// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId, type ChannelId } from "../../../model/channelId";
import type { ChannelRules } from "../../../rules/types";
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import {
  DAY_MS,
  DAY_START_MS,
  libraryOf,
  nextDayStart,
  planOf,
  channelOf,
} from "../../../testing/plannerFixtures";
import { Src, rules } from "../../../testing/snapshots";
import { NO_NAMES, SERVER, USER } from "../../../testing/catalogFixtures";
import { ChannelFloors } from "../channelFloors";
import { FloorMigration } from "../floorMigration";
import {
  channelNumber,
  copyLineupChannel,
  createLineup,
  createLineupChannel,
  customSource,
  LineupIds,
  starterSource,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { LineupPlanner } from "../lineupPlanner";
import { MovedNotice, movedNotice } from "../movedNotice";
import { StarterCatalog } from "../starterCatalog";

// Ported from BandFloorsTest.kt (#1097, #1115, #1108), the stored-move half: `FloorMigration`, `MovedNotice` and the planner's
// use of them. The number paths (`LineupEdits`' BelowBand refusal) are the next PR's half. The reference's `EditRefusal` and
// `LineupEdit` rows of `aNumberlessStarterSwitchedOnIsHeldToItsRecipesBandFloor` are there too.

const DAY = 20_000n;
const kidKey = [...StarterCatalog.EVER_KID_SAFE_KEYS][0] as string;
const catalog = testCatalog(
  [recipeOf("western", 310), recipeOf("family", 40), recipeOf("teen", 70)],
  { retiredNumbers: new Set([100, 601]) },
);

const rulesOf = (max: string | null = null): ChannelRules =>
  rules([Src.genre("drama")], { maxRating: max });

function channel(
  id: ChannelId,
  defaultNumber: number | null,
  numberOverride: number | null,
  source: LineupChannel["source"],
  state: LineupChannel["state"] = "on",
): LineupChannel {
  return createLineupChannel({
    id,
    defaultNumber,
    numberOverride,
    nameOverride: null,
    state,
    source,
    onSinceMs: 5n,
  });
}

const custom = (
  name: string,
  number: number | null,
  ceiling: string | null = null,
) =>
  channel(
    channelId(`custom:${name}`),
    null,
    number,
    customSource(rulesOf(ceiling)),
    number === null ? "shelf" : "on",
  );

const starter = (
  key: string,
  def: number | null,
  override: number | null = null,
) =>
  channel(
    LineupIds.starter(key),
    def,
    override,
    starterSource({ recipeKey: key, edited: false, rules: rulesOf() }),
  );

const migrate = (...channels: LineupChannel[]) =>
  FloorMigration.apply(channels, catalog, DAY).channels;
const numberOf = (list: readonly LineupChannel[], c: LineupChannel) =>
  channelNumber(list.find((x) => x.id.value === c.id.value) as LineupChannel);
const byId = (list: readonly LineupChannel[], c: LineupChannel) =>
  list.find((x) => x.id.value === c.id.value) as LineupChannel;

describe("FloorMigration", () => {
  // Opus review of PR 5a: the band edges, one channel at a time. A channel exactly at its floor stays; one below moves.
  it("the band edges: at the floor stays, one below moves", () => {
    const table: readonly (readonly [string, number, string | null, number])[] =
      [
        ["teen66", 66, "TV-14", 67],
        ["adult99", 99, null, 600],
        ["pg33", 33, "PG", 33],
        ["none34", 34, null, 600],
        ["pg34", 34, "PG", 34],
        ["teen67", 67, "TV-14", 67],
        ["adult101", 101, null, 101],
      ];
    for (const [name, number, ceiling, expected] of table) {
      const c = custom(name, number, ceiling);
      const out = FloorMigration.apply([c], catalog, DAY).channels;
      expect({ name, got: numberOf(out, c) }).toEqual({ name, got: expected });
    }
  });

  it("aStoredCustomBelowItsFloorMovesUpOnceToTheFirstFreeNumberInItsBand", () => {
    const adult = custom("adult", 50);
    const teenCustom = custom("teen", 40, "TV-14");
    const heldBy = custom("held", 67, "TV-14");
    const old = migrate(starter("western", 310), adult, teenCustom, heldBy);
    // An Adult channel goes to 600-899 (601 is retired); 67 is held, so the Teen one takes 68.
    expect(numberOf(old, adult)).toBe(600);
    expect(numberOf(old, teenCustom)).toBe(68);
    expect(numberOf(old, heldBy)).toBe(67);
  });

  it("theStoredMoveIsOnceNeverDownNeverDeletedAndNeverOnAHeldOrRetiredNumber", () => {
    const offenders = [1, 2, 3, 4].map((i) => custom(`o${i}`, 60 + i));
    const pg = custom("pg", 40, "PG");
    const others = [
      ...Array.from({ length: 10 }, (_, i) => custom(`c${101 + i}`, 101 + i)),
      starter("western", 310, 111),
    ];
    const all = [...offenders, pg, ...others];
    const once = FloorMigration.apply(all, catalog, DAY).channels;
    expect(once.length).toBe(all.length);
    expect(once.map((c) => c.id.value)).toEqual(all.map((c) => c.id.value));
    const numbers = once.map((c) => channelNumber(c) as number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numbers.includes(601)).toBe(false);
    all.forEach((before, i) => {
      expect(
        (channelNumber(once[i]) as number) >= (channelNumber(before) as number),
      ).toBe(true);
    });
    expect(numberOf(once, pg)).toBe(40);
    expect(FloorMigration.apply(once, catalog, DAY).channels).toEqual(once);
  });

  // A built-in a viewer's number put below its band (#1078 allowed it) goes back to its default, and says so.
  it("aBuiltInBelowItsBandGoesBackToItsDefaultNumber", () => {
    const western = starter("western", 310, 98);
    const teenOne = starter("teen", 70, 50);
    const result = FloorMigration.apply([western, teenOne], catalog, DAY);
    expect(byId(result.channels, western).numberOverride).toBeNull();
    expect(numberOf(result.channels, western)).toBe(310);
    expect(numberOf(result.channels, teenOne)).toBe(70);
    expect(result.notices).toEqual(
      expect.arrayContaining([
        movedNotice(western.id, 98, 310, DAY),
        movedNotice(teenOne.id, 50, 70, DAY),
      ]),
    );
    expect(result.notices.length).toBe(2);
    const again = FloorMigration.apply(result.channels, catalog, DAY);
    expect(again.channels).toEqual(result.channels);
    expect(again.notices).toEqual([]);
  });

  it("aBuiltInWhoseDefaultIsHeldTakesTheFirstFreeNumberInItsBandAtOrAboveTheFloor", () => {
    const western = starter("western", 310, 50);
    const holder = custom("holder", 310);
    const result = FloorMigration.apply(
      [western, holder],
      catalog,
      DAY,
    ).channels;
    // Its own recipe band is 300-399: 310 is held, 300 is free.
    expect(numberOf(result, western)).toBe(300);
    expect(numberOf(result, holder)).toBe(310);
  });

  it("aRetiredBuiltInFallsBackToTheCustomRangeOnlyWhenItsBandIsFull", () => {
    const retired = channel(
      channelId("starter:gone"),
      150,
      60,
      customSource(rulesOf()),
    );
    expect(
      channelNumber(FloorMigration.apply([retired], catalog, DAY).channels[0]),
    ).toBe(150);
    const full = [
      ...Array.from({ length: 100 }, (_, i) => 100 + i)
        .filter((n) => n !== 150)
        .map((n) => custom(`g${n}`, n)),
      custom("holder", 150),
    ];
    const moved = FloorMigration.apply(
      [...full, retired],
      catalog,
      DAY,
    ).channels;
    expect(numberOf(moved, retired)).toBe(600);
  });

  it("aChannelWhoseBandAndTheCustomRangeAreFullStillMovesUpAboveItsFloor", () => {
    const full = [
      ...Array.from({ length: 33 }, (_, i) =>
        custom(`t${67 + i}`, 67 + i, "TV-14"),
      ),
      ...Array.from({ length: 300 }, (_, i) => custom(`c${600 + i}`, 600 + i)),
    ];
    const offender = custom("low", 40, "TV-14");
    const moved = numberOf(
      FloorMigration.apply([...full, offender], catalog, DAY).channels,
      offender,
    ) as number;
    expect(moved >= 67 && moved !== 100 && moved !== 601).toBe(true);
  });

  it("aBandWithNoFreeNumberSendsTheChannelToTheCustomRange", () => {
    const full = Array.from({ length: 33 }, (_, i) =>
      custom(`t${67 + i}`, 67 + i, "TV-14"),
    );
    const offender = custom("low", 40, "TV-14");
    const moved = FloorMigration.apply(
      [...full, offender],
      catalog,
      DAY,
    ).channels;
    expect(numberOf(moved, offender)).toBe(600);
  });

  it("theStoredMoveLeavesKidsNumberlessAndInBandChannelsAlone", () => {
    const unchanged = [
      custom("kid", 12),
      custom("shelf", null),
      starter(kidKey, 5),
      starter("family", 40, 50),
      starter("teen", 70),
    ];
    expect(FloorMigration.apply(unchanged, catalog, DAY).channels).toEqual(
      unchanged,
    );
  });

  it("theMovedNumberIsTheOverrideOrTheDefaultWhicheverTheChannelHeld", () => {
    const byDefault = copyLineupChannel(custom("d", null), {
      defaultNumber: 50,
      state: "on",
    });
    const moved = migrate(byDefault)[0];
    expect(moved.defaultNumber).toBe(600);
    expect(moved.numberOverride).toBeNull();
  });

  it("aChannelThatStaysPutKeepsItsNumberHeldForTheOthers", () => {
    // Adult at 67 finds nothing free from 100 up (all full), so it stays; the Teen one at 40 must not take 67.
    const full = Array.from({ length: 900 }, (_, i) =>
      custom(`g${100 + i}`, 100 + i),
    );
    const stuck = custom("stuck", 67);
    const teenCustom = custom("teen", 40, "TV-14");
    const out = FloorMigration.apply(
      [...full, stuck, teenCustom],
      catalog,
      DAY,
    ).channels;
    const numbers = out.map((c) => channelNumber(c) as number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(numberOf(out, teenCustom)).toBe(68);
  });

  it("aCustomOffenderDoesNotTakeABuiltInOffendersDefault", () => {
    // The Adult custom at 40 is processed first and, with 600-899 and 100-319 full, would reach 320: the default the built-in
    // (not in the catalog, at 50) is going back to.
    const oldTimer = starter("oldtimer", 320, 50);
    const adult = custom("adult", 40);
    const full = [
      ...Array.from({ length: 220 }, (_, i) => custom(`g${100 + i}`, 100 + i)),
      ...Array.from({ length: 300 }, (_, i) => custom(`c${600 + i}`, 600 + i)),
    ];
    const result = FloorMigration.apply(
      [...full, oldTimer, adult],
      catalog,
      DAY,
    ).channels;
    expect(numberOf(result, oldTimer)).toBe(320);
    expect(numberOf(result, adult)).not.toBe(320);
  });

  // The built-in's default (70) is held only by an offender (the Adult custom at 70): once that has moved on, the built-in
  // returns to it rather than keeping its override. Never down, no number twice, and idempotent.
  it("aBuiltInReturnsToADefaultOnlyAnotherOffenderWasHolding", () => {
    const teenOne = starter("teen", 70, 40);
    const adult = custom("adult", 70);
    const result = FloorMigration.apply([teenOne, adult], catalog, DAY);
    expect(numberOf(result.channels, teenOne)).toBe(70);
    expect(byId(result.channels, teenOne).numberOverride).toBeNull();
    expect((numberOf(result.channels, adult) as number) >= 100).toBe(true);
    expect(new Set(result.channels.map((c) => channelNumber(c))).size).toBe(2);
    const again = FloorMigration.apply(result.channels, catalog, DAY);
    expect(again.channels).toEqual(result.channels);
    expect(again.notices).toEqual([]);
  });

  // Not in Fire's test: a built-in "goes back" to its default only when that is at or above its floor.
  it("a built-in whose default is itself below its floor does not go back to it", () => {
    // `teen` is a Teen recipe (floor 67); its stored default 50 is below that, like its override 40.
    const teenOne = starter("teen", 50, 40);
    const result = FloorMigration.apply([teenOne], catalog, DAY).channels;
    const number = numberOf(result, teenOne) as number;
    expect(number).toBeGreaterThanOrEqual(67);
  });

  // Not in Fire's test: a built-in whose recipe is still in the catalog never falls to the custom range 600-899, only a retired
  // one does; with its band full it takes any free number from its floor up.
  it("a built-in still in the catalog never falls to the custom range", () => {
    const teenOne = starter("teen", 70, 50);
    const full = Array.from({ length: 33 }, (_, i) =>
      custom(`t${67 + i}`, 67 + i, "TV-14"),
    ).filter((c) => channelNumber(c) !== 70);
    const holder = custom("holder", 70, "TV-14");
    const result = FloorMigration.apply(
      [teenOne, holder, ...full],
      catalog,
      DAY,
    ).channels;
    const number = numberOf(result, teenOne) as number;
    expect(number).toBeGreaterThanOrEqual(67);
    expect(number >= 600 && number <= 899).toBe(false);
  });

  // Not in Fire's test: the channels the migration leaves alone are exactly those in `waiting`, and nothing else is spared.
  it("a channel in waiting is left alone, whatever its number", () => {
    const low = custom("low", 50);
    const other = custom("other", 51);
    const waiting = new Set([low.id.value]);
    const result = FloorMigration.apply([low, other], catalog, DAY, waiting);
    expect(numberOf(result.channels, low)).toBe(50);
    expect(numberOf(result.channels, other)).toBe(600);
    expect(result.notices.map((n) => n.id.value)).toEqual([other.id.value]);
  });

  it("an unusable channel is never moved", () => {
    const u = channel(channelId("custom:u"), null, 50, {
      kind: "unusable",
      rawJson: "{}",
    });
    expect(FloorMigration.apply([u], catalog, DAY).channels).toEqual([u]);
  });

  it("a kid channel at a kid number is no offender", () => {
    const kid = custom("kid", 12);
    const result = migrate(kid);
    expect(numberOf(result, kid)).toBe(12);
  });
});

describe("MovedNotice", () => {
  const id = channelId("custom:a");

  it("KEEP_DAYS is sixty and dayOf is the UTC epoch day, flooring", () => {
    expect(MovedNotice.KEEP_DAYS).toBe(60n);
    expect(MovedNotice.dayOf(0n)).toBe(0n);
    expect(MovedNotice.dayOf(86_399_999n)).toBe(0n);
    expect(MovedNotice.dayOf(86_400_000n)).toBe(1n);
    expect(MovedNotice.dayOf(-1n)).toBe(-1n);
  });

  it("live keeps a notice of a listed channel up to KEEP_DAYS old, and clamps a future day to today", () => {
    const ids = new Set([id.value]);
    const fresh = movedNotice(id, 1, 2, 100n);
    expect(MovedNotice.live([fresh], ids, 160n)).toEqual([fresh]);
    expect(MovedNotice.live([fresh], ids, 161n)).toEqual([]);
    expect(MovedNotice.live([fresh], new Set(), 100n)).toEqual([]);
    // A notice dated after today (a clock set ahead) is today's, so it still ends KEEP_DAYS on.
    expect(MovedNotice.live([movedNotice(id, 1, 2, 500n)], ids, 100n)).toEqual([
      movedNotice(id, 1, 2, 100n),
    ]);
  });
});

// The planner's use of the migration.
const keys = [
  ["alpha", 110],
  ["bravo", 120],
  ["charlie", 210],
  ["delta", 310],
  ["echo", 410],
] as const;
function plannerSetup() {
  const plain = testCatalog([
    ...keys.map(([k, n]) => recipeOf(k, n)),
    recipeOf("late", 520, { optIn: true }),
  ]);
  const library = libraryOf(
    new Map([...keys.map(([k]) => [k, 30] as const), ["late", 30] as const]),
  );
  return { plain, library, first: planOf(null, library, plain) };
}
const withChannels = (l: Lineup, channels: readonly LineupChannel[]) =>
  createLineup({ ...l, channels });

describe("the planner and the band floors", () => {
  it("thePlannerBringsAStoredLineupInOnItsNextRefresh", () => {
    const { plain, library, first } = plannerSetup();
    const low = custom("low", 50);
    const stored = withChannels(first, [...first.channels, low]);
    const next = planOf(stored, library, plain, { nowMs: 2_000n });
    expect(numberOf(next.channels, low)).toBe(600);
    expect(next.channels.length).toBe(stored.channels.length);
    expect(planOf(next, library, plain, { nowMs: 2_000n }).channels).toEqual(
      next.channels,
    );
    expect(planOf(next, library, plain, { nowMs: 3_000n }).channels).toEqual(
      next.channels,
    );
  });

  it("aMovedChannelIsNotedOnceAndNoChannelStaysBelowItsFloor", () => {
    const { plain, library, first } = plannerSetup();
    const low = custom("low", 50);
    const alpha = copyLineupChannel(channelOf(first, "alpha"), {
      numberOverride: 98,
    });
    const stored = withChannels(first, [
      ...first.channels.filter((c) => c.id.value !== alpha.id.value),
      alpha,
      low,
    ]);
    const next = planOf(stored, library, plain, { nowMs: 2_000n });
    expect(new Set(next.movedNotices.map((n) => n.id.value))).toEqual(
      new Set([low.id.value, alpha.id.value]),
    );
    expect(channelNumber(channelOf(next, "alpha"))).toBe(110);
    expect(
      next.channels.every(
        (c) =>
          ChannelFloors.of(c, plain) <=
          (channelNumber(c) ?? Number.MAX_SAFE_INTEGER),
      ),
    ).toBe(true);
    const later = planOf(next, library, plain, { nowMs: 3_000n });
    expect(later.movedNotices).toEqual(next.movedNotices);
  });

  it("aResetKeepsTheViewersChannelsInLineWithTheFloors", () => {
    const { plain, library } = plannerSetup();
    const low = custom("low", 50);
    const day = nextDayStart(1_000n);
    const reset = LineupPlanner.plan(
      null,
      SERVER,
      USER,
      0,
      library,
      NO_NAMES,
      1_000n,
      day,
      { catalog: plain, kept: [low] },
    );
    expect(numberOf(reset.channels, low)).toBe(600);
  });

  // A notice lives KEEP_DAYS days: kept on the last of them, dropped the day after.
  it("aNoticeIsKeptForSixtyDaysAndThenDropped", () => {
    const { plain, library, first } = plannerSetup();
    const alpha = channelOf(first, "alpha").id;
    const made = 100n;
    const stored = createLineup({
      ...first,
      movedNotices: [movedNotice(alpha, 50, 110, made)],
    });
    const at = (day: bigint) =>
      planOf(stored, library, plain, { nowMs: day * DAY_MS + DAY_START_MS })
        .movedNotices;
    expect(MovedNotice.KEEP_DAYS).toBe(60n);
    expect(at(made + 60n).length).toBe(1);
    expect(at(made + 14n + 1n).length).toBe(1);
    expect(at(made + 61n)).toEqual([]);
    expect(at(made).length).toBe(1);
  });

  it("aResetKeepsThePendingNoticesOfTheChannelsItKeeps", () => {
    const { plain, library } = plannerSetup();
    const mine = custom("mine", 650);
    const gone = channelId("custom:gone");
    const notices = [
      movedNotice(mine.id, 50, 650, 0n),
      movedNotice(gone, 40, 600, 0n),
    ];
    const day = nextDayStart(1_000n);
    const reset = LineupPlanner.plan(
      null,
      SERVER,
      USER,
      0,
      library,
      NO_NAMES,
      1_000n,
      day,
      { catalog: plain, kept: [mine], movedNotices: notices },
    );
    expect(reset.movedNotices).toEqual([movedNotice(mine.id, 50, 650, 0n)]);
  });
});

// Ported from PendingRenumberingFloorsTest.kt (#1115, L4): a catalog bump waits for a full collection pass, and
// `CatalogRenumbering` runs only then. Until it does, the floor work must not touch a built-in whose recipe the new catalog
// moves up a band.
describe("a catalog that still waits", () => {
  const others = [
    ["alpha", 110],
    ["bravo", 120],
    ["charlie", 210],
    ["delta", 310],
    ["echo", 410],
    ["tots", 10],
  ].map(([k, n]) => recipeOf(k as string, n as number));
  const old = testCatalog([...others, recipeOf("mover", 40)], {
    version: StarterCatalog.YOUNG_BANDS_VERSION - 1,
  });
  const newer = testCatalog([...others, recipeOf("mover", 70)], {
    version: StarterCatalog.YOUNG_BANDS_VERSION,
  });
  const fills = (c: typeof old) =>
    new Map(c.recipes.map((r) => [r.key, 24] as const));

  function installed(): Lineup {
    const first = planOf(null, libraryOf(fills(old)), old);
    expect(first.finalised).toBe(true);
    return createLineup({
      ...first,
      channels: first.channels.map((c) =>
        c.id.value === "starter:mover"
          ? copyLineupChannel(c, { defaultNumber: 40, numberOverride: null })
          : c,
      ),
    });
  }
  const replan = (lineup: Lineup, synced: boolean) =>
    planOf(
      lineup,
      libraryOf(fills(newer), { collectionsSynced: synced }),
      newer,
      {
        nowMs: 9_000n,
      },
    );

  it("aBuiltInWhoseRecipeMovesUpABandStaysPutUntilTheCollectionPassThenTakesTheCatalogNumber", () => {
    const before = installed();
    const waiting = replan(before, false);
    expect(waiting.catalogVersion).toBe(before.catalogVersion);
    expect(waiting.channels).toEqual(before.channels);
    expect(waiting.movedNotices).toEqual([]);
    const synced = replan(waiting, true);
    const mover = channelOf(synced, "mover");
    expect(channelNumber(mover)).toBe(70);
    expect(mover.numberOverride).toBeNull();
    const numbers = synced.channels
      .map((c) => channelNumber(c))
      .filter((n): n is number => n !== null);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(synced.movedNotices.some((n) => n.id.value === mover.id.value)).toBe(
      false,
    );
  });

  // Not in Fire's test: with the guard removed the floor work would move the mover (floor 67) from 40 while the catalog waits.
  // Another channel below its floor that the catalog does not move (a built-in the viewer numbered below its band) still moves.
  it("a waiting channel is the only thing spared: another channel below its floor still moves", () => {
    const base = installed();
    const before = createLineup({
      ...base,
      channels: base.channels.map((c) =>
        c.id.value === "starter:alpha"
          ? copyLineupChannel(c, { numberOverride: 98 })
          : c,
      ),
    });
    const waiting = replan(before, false);
    expect(channelNumber(channelOf(waiting, "alpha"))).toBe(110);
    expect(channelNumber(channelOf(waiting, "mover"))).toBe(40);
  });
});
