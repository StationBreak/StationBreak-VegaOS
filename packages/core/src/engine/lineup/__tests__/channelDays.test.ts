// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { Pool, PoolCounts } from "../../pool";
import type { ChannelRules } from "../../../rules/types";
import { NO_EXTRAS } from "../../../rules/types";
import type { RuleItem, RuleSnapshot } from "../../../model/types";
import { idOf, movie, snapshot } from "../../../testing/snapshots";
import {
  channelDays,
  channelDaysAsync,
  Ceilings,
  KIDS_MAX_RATING,
  displayName,
  hiddenReason,
  lineupChannelOrder,
  type ChannelDay,
} from "../channelDays";
import {
  createLineup,
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  starterSource,
  type ChannelState,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import { ratingRank } from "../../../rules/rating";
import { StarterCatalog } from "../starterCatalog";
import { StepsCancelled, type StepObserver } from "../../stepping";
import { POOL_STEP_ITEMS } from "../../poolEvaluator";

// The pure day build of the reference's `core:domain` (`LineupDays`, `BuiltInScheduleSource.channelDays`). The reference
// has no unit test of these on their own that this port can take over (its tests run over a database and a clock), so
// these are written for this port with the same synthetic inputs the engine tests use; the whole path is proven against
// the reference's own days by the agreement test.

const SERVER = idOf(0x5e);
const USER = idOf(0x5f);
const HOUR = 3_600_000n;
const DAY = 24n * HOUR;
// A moment at noon UTC: the broadcast day is 06:00 to 06:00, so the day's start is six hours before.
const AT = 1_792_411_200_000n;
const DAY_START = AT - 6n * HOUR;

function rules(genre: string, maxRating: string | null = null): ChannelRules {
  return {
    formatVersion: 1,
    name: null,
    seed: 7n,
    sources: [{ kind: "genre", name: genre, extras: NO_EXTRAS }],
    exclusions: null,
    maxRating,
    ordering: null,
    timing: {
      blockLength: null,
      alignToGrid: null,
      epochHours: null,
      graceHours: null,
      gridMinutes: null,
      minRuntimeSeconds: null,
      broadcastDay: { utcOffsetMinutes: 0, start: null, extras: NO_EXTRAS },
      extras: NO_EXTRAS,
    },
    filler: null,
    filters: null,
    extras: NO_EXTRAS,
  };
}

interface ChannelOptions {
  readonly state?: ChannelState;
  readonly onSinceMs?: bigint;
  readonly name?: string | null;
}

function custom(
  id: string,
  number: number,
  forRules: ChannelRules,
  o: ChannelOptions = {},
): LineupChannel {
  return createLineupChannel({
    id: { idKind: "ChannelId", value: id },
    defaultNumber: number,
    numberOverride: null,
    nameOverride: o.name ?? null,
    state: o.state ?? "on",
    source: customSource(forRules),
    onSinceMs: o.onSinceMs ?? 0n,
  });
}

function leftovers(key: string, number: number): LineupChannel {
  return createLineupChannel({
    id: LineupIds.leftovers(key),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: leftoversSource({ recipeKey: key, maxRating: null }),
    onSinceMs: 0n,
  });
}

function lineupOf(...channels: LineupChannel[]): Lineup {
  return createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: StarterCatalog.VERSION,
    utcOffsetMinutes: 0,
    finalised: true,
    channels,
  });
}

// Comedies 1 to 3 and dramas 4 to 6, each 30 minutes, rated G, in canonical-ID order.
function library(extra: readonly RuleItem[] = []): RuleSnapshot {
  const items = [1, 2, 3].map((n) =>
    movie(idOf(n), { genres: ["Comedy"], rating: "G" }),
  );
  items.push(
    ...[4, 5, 6].map((n) => movie(idOf(n), { genres: ["Drama"], rating: "G" })),
  );
  return snapshot({
    items: [...items, ...extra].sort((a, b) =>
      a.item.id < b.item.id ? -1 : 1,
    ),
  });
}

function daysOf(
  lineup: Lineup,
  base: RuleSnapshot,
  extrasFromMs: bigint | null = null,
  at = AT,
): readonly ChannelDay[] {
  return channelDays(lineup, at, (cutoffMs) => ({ ...base, cutoffMs }), {
    extrasFromMs,
  });
}

function idsOf(day: ChannelDay): string[] {
  return day.pool.map((item) => item.id).sort();
}

describe("channelDays", () => {
  it("giveEachSwitchedOnChannelItsDayInNumberOrder", () => {
    const lineup = lineupOf(
      custom("custom:b", 120, rules("Drama")),
      custom("custom:a", 110, rules("Comedy")),
      custom("custom:off", 105, rules("Comedy"), { state: "shelf" }),
    );
    const days = daysOf(lineup, library());
    expect(days.map((d) => d.channel.id.value)).toEqual([
      "custom:a",
      "custom:b",
    ]);
    for (const day of days) {
      expect(day.epochStartMs).toBe(DAY_START);
      expect(day.epochEndMs).toBe(DAY_START + DAY);
      expect(day.n).toBe(DAY_START / DAY);
      // The blocks tile the day, half-open.
      expect(day.day.blocks[0].startMs).toBe(day.epochStartMs);
      expect(day.day.blocks[day.day.blocks.length - 1].endMs).toBe(
        day.epochEndMs,
      );
      day.day.blocks.slice(1).forEach((block, i) => {
        expect(block.startMs).toBe(day.day.blocks[i].endMs);
      });
    }
    expect(days[0].hidden).toBeNull();
    expect(idsOf(days[0])).toEqual([idOf(1), idOf(2), idOf(3)]);
  });

  it("aLeftoversChannelAirsWhatNoOtherChannelClaims", () => {
    const lineup = lineupOf(
      custom("custom:a", 110, rules("Comedy")),
      leftovers("odds-and-ends", 199),
    );
    const days = daysOf(lineup, library());
    expect(idsOf(days[1])).toEqual([idOf(4), idOf(5), idOf(6)]);
    expect(days[1].settings.orderingMode).toBe("shuffle");
  });

  it("aHiddenChannelsPoolIsWithheldFromTheLeftovers", () => {
    const lineup = lineupOf(
      custom("custom:a", 110, rules("Comedy")),
      custom("custom:h", 130, rules("Drama"), { state: "userHidden" }),
      leftovers("odds-and-ends", 199),
    );
    const days = daysOf(lineup, library());
    // The hidden channel has no day, and what it would air stays off the leftovers: nothing is left.
    expect(days.map((d) => d.channel.id.value)).toEqual([
      "custom:a",
      "leftovers:odds-and-ends",
    ]);
    expect(days[1].pool).toEqual([]);
    expect(days[1].hidden).toBe("NoMatches");
    expect(days[1].day.blocks.map((b) => b.content.kind)).toEqual(["Slate"]);
  });

  it("aChannelStartingOnALaterDayIsEmptyAndClaimsNothing", () => {
    const lineup = lineupOf(
      custom("custom:a", 110, rules("Comedy"), { onSinceMs: DAY_START + DAY }),
      leftovers("odds-and-ends", 199),
    );
    const days = daysOf(lineup, library());
    expect(days[0].hidden).toBe("EmptyToday");
    expect(days[0].pool).toEqual([]);
    // Nothing is claimed by it, so the leftovers air everything.
    expect(days[1].pool).toHaveLength(6);
  });

  it("aGenreNothingMatchesIsHiddenAsNoMatches", () => {
    const days = daysOf(
      lineupOf(custom("custom:a", 110, rules("Western"))),
      library(),
    );
    expect(days[0].hidden).toBe("NoMatches");
    expect(days[0].day.blocks).toHaveLength(1);
    expect(days[0].day.blocks[0].content.kind).toBe("Slate");
  });

  it("aCeilingBlocksWhatIsAboveItAndSaysSo", () => {
    const strict = snapshot({
      items: [movie(idOf(1), { genres: ["Comedy"], rating: "R" })],
    });
    const days = daysOf(
      lineupOf(custom("custom:a", 120, rules("Comedy", "PG"))),
      strict,
    );
    expect(days[0].hidden).toBe("AllBlockedByCeiling");
    expect(days[0].ceilingRank).toBe(2);
  });

  it("theExtrasFilterAppliesFromItsBoundaryOn", () => {
    const trailer: RuleItem = {
      ...movie(idOf(7), {
        genres: ["Comedy"],
        rating: "G",
        runtimeMs: 300_000n,
      }),
      name: "Official Trailer",
    };
    const lineup = lineupOf(custom("custom:a", 110, rules("Comedy")));
    const base = library([trailer]);
    // Before the filter's boundary the trailer airs; from it it does not.
    expect(idsOf(daysOf(lineup, base, null)[0])).toContain(idOf(7));
    expect(idsOf(daysOf(lineup, base, DAY_START + 1n)[0])).toContain(idOf(7));
    expect(idsOf(daysOf(lineup, base, DAY_START)[0])).not.toContain(idOf(7));
    expect(idsOf(daysOf(lineup, base, -(1n << 63n))[0])).not.toContain(idOf(7));
  });

  it("buildsTheDayThatHoldsTheMomentAskedAbout", () => {
    const lineup = lineupOf(custom("custom:a", 110, rules("Comedy")));
    const next = daysOf(lineup, library(), null, AT + DAY)[0];
    expect(next.n).toBe(DAY_START / DAY + 1n);
    expect(next.epochStartMs).toBe(DAY_START + DAY);
  });
});

// The one window where the day build still holds a custom channel at 34 to 99 to PG (stricter than the reference): a lineup stored
// before catalog 8, whose old kids customs wait for the catalog (`pendingRenumbering`). `lineupCatalogVersion` is the lineup's.
describe("Ceilings in a lineup from before catalog 8", () => {
  const old = (number: number, r = rules("Comedy")) =>
    custom("custom:old", number, r);
  const before = StarterCatalog.YOUNG_BANDS_VERSION - 1;

  it("holds a custom channel at 34 to 99 to PG only while the lineup is below catalog 8", () => {
    const held = new Ceilings(StarterCatalog, before);
    const free = new Ceilings(
      StarterCatalog,
      StarterCatalog.YOUNG_BANDS_VERSION,
    );
    const none = new Ceilings(StarterCatalog);
    for (const n of [34, 50, 99]) {
      for (const [stored, expected] of [
        [null, "PG"],
        ["R", "PG"],
        ["TV-14", "PG"],
        ["PG", "PG"],
        ["G", "G"],
      ] as const) {
        const c = old(n, rules("Comedy", stored));
        expect({ n, stored, got: held.of(c) }).toEqual({
          n,
          stored,
          got: expected,
        });
        expect({ n, stored, got: free.of(c) }).toEqual({
          n,
          stored,
          got: stored,
        });
        expect({ n, stored, got: none.of(c) }).toEqual({
          n,
          stored,
          got: stored,
        });
      }
    }
  });

  it("holds nothing outside 34 to 99 and nothing that is not a custom channel", () => {
    const held = new Ceilings(StarterCatalog, before);
    expect(held.of(old(100, rules("Comedy", "R")))).toBe("R");
    expect(held.of(old(150))).toBeNull();
    // 33 is the Kids band: capped by number as always.
    expect(held.of(old(33, rules("Comedy", "R")))).toBe("PG");
    const odds = leftovers("odds-and-ends", 199);
    expect(held.of(odds)).toBe(new Ceilings(StarterCatalog).of(odds));
    // A built-in at 80 is capped by its band (TV-14), not by the window (PG): the window is for custom-source channels only.
    const teen = createLineupChannel({
      id: LineupIds.starter("prime-time-pals"),
      defaultNumber: 80,
      numberOverride: null,
      nameOverride: null,
      state: "on",
      source: starterSource({
        recipeKey: "prime-time-pals",
        edited: true,
        rules: rules("Comedy", "R"),
      }),
      onSinceMs: 0n,
    });
    expect(held.of(teen)).toBe("TV-14");
  });

  it("the day of such a channel airs only within PG until the lineup takes the catalog", () => {
    const rated = movie(idOf(7), { genres: ["Comedy"], rating: "R" });
    const lib = library([rated]);
    const channel = old(50);
    const at = (version: number) =>
      daysOf(
        createLineup({ ...lineupOf(channel), catalogVersion: version }),
        lib,
      ).find((d) => d.channel.id.value === "custom:old") as ChannelDay;
    expect(idsOf(at(before))).not.toContain(idOf(7));
    expect(idsOf(at(before)).length).toBeGreaterThan(0);
    expect(idsOf(at(StarterCatalog.YOUNG_BANDS_VERSION))).toContain(idOf(7));
  });
});

describe("Ceilings", () => {
  const ceilings = new Ceilings(StarterCatalog);

  it("holdsAChannelInTheKidsBandToPg", () => {
    expect(ceilings.of(custom("custom:k", 20, rules("Comedy")))).toBe("PG");
    expect(ceilings.of(custom("custom:k", 20, rules("Comedy", "R")))).toBe(
      "PG",
    );
    expect(ceilings.of(custom("custom:k", 20, rules("Comedy", "G")))).toBe("G");
    expect(ceilings.of(custom("custom:g", 150, rules("Comedy")))).toBeNull();
  });

  // A Family recipe that was kid-safe before catalog 8 is no kid channel, but an edited one never leaves PG (#1002).
  it("holdsAnEverKidSafeFamilyStarterToPgWhateverItsStoredCeiling", () => {
    const edited = (key: string, number: number, r: ChannelRules) =>
      createLineupChannel({
        id: LineupIds.starter(key),
        defaultNumber: number,
        numberOverride: null,
        nameOverride: null,
        state: "on",
        source: starterSource({ recipeKey: key, edited: true, rules: r }),
        onSinceMs: 0n,
      });
    expect(ceilings.of(edited("once-upon", 36, rules("Comedy", "R")))).toBe(
      "PG",
    );
    expect(ceilings.of(edited("once-upon", 36, rules("Comedy", "G")))).toBe(
      "G",
    );
    // A Family starter that is new at catalog 8 is not ever kid-safe: its stored ceiling stands outside the young bands...
    expect(
      ceilings.of(edited("prime-time-pals", 150, rules("Comedy", "R"))),
    ).toBe("R");
    // ...and inside the Family band the band cap holds it to PG wherever it is moved (#1078, `ChannelCeilings`).
    expect(
      ceilings.of(edited("prime-time-pals", 60, rules("Comedy", "R"))),
    ).toBe("PG");
  });

  // The reference gives a viewer's own custom channel no hidden cap: its stored ceiling stands wherever it is numbered, except in
  // the Kids band (1 to 33), where it is a kid channel by number and capped at PG. The port used to hold one numbered 34 to 99 to
  // PG (#221, #222) until the band floors were ported: now the migration moves a channel whose ceiling is above its band up, and
  // the edits refuse to place one below its floor.
  it("keepsACustomChannelsStoredCeilingAt34And99AsTheReferenceDoes", () => {
    const stored: readonly (string | null)[] = [null, "R", "TV-14", "PG", "G"];
    for (const n of [34, 99, 100]) {
      for (const ceiling of stored) {
        expect({
          n,
          ceiling,
          got: ceilings.of(custom(`custom:t${n}`, n, rules("Comedy", ceiling))),
        }).toEqual({ n, ceiling, got: ceiling });
      }
    }
    // 33 is the Kids band: a kid channel by number, capped at PG; a ceiling at or below it stands.
    for (const ceiling of stored) {
      const kidsExpected =
        ceiling === "PG" || ceiling === "G" ? ceiling : KIDS_MAX_RATING;
      expect({
        ceiling,
        got: ceilings.of(custom("custom:t33", 33, rules("Comedy", ceiling))),
      }).toEqual({ ceiling, got: kidsExpected });
    }
    expect(ratingRank(KIDS_MAX_RATING)).not.toBeNull();
  });

  it("holdsACustomChannelInTheKidsBandToPgByItsNumber", () => {
    for (const n of [1, 20, 33]) {
      expect({
        n,
        ceiling: ceilings.of(custom(`custom:${n}`, n, rules("Comedy", "R"))),
      }).toEqual({ n, ceiling: "PG" });
    }
  });

  it("holdsNoCustomChannelNumberedWhereTheKidsBandWasToPg", () => {
    for (const n of [34, 50, 99]) {
      expect({
        n,
        ceiling: ceilings.of(custom(`custom:${n}`, n, rules("Comedy", "R"))),
      }).toEqual({ n, ceiling: "R" });
    }
    expect(ceilings.of(custom("custom:o", 50, rules("Comedy", "G")))).toBe("G");
    expect(ceilings.of(custom("custom:g", 100, rules("Comedy", "R")))).toBe(
      "R",
    );
  });

  // A retired kid recipe migrates to a custom channel that keeps its ID: it is held to PG whatever its stored ceiling (#224).
  it("holdsAMigratedRetiredKidChannelToPgWhateverItsStoredCeiling", () => {
    for (const number of [44, 72, 150]) {
      expect(
        ceilings.of(custom("starter:lights-out", number, rules("Comedy", "R"))),
      ).toBe("PG");
      expect(
        ceilings.of(
          custom("starter:tall-tales-club", number, rules("Comedy", "G")),
        ),
      ).toBe("G");
    }
    // Not a kid key: a stored R stands at 150.
    expect(
      ceilings.of(custom("starter:western", 150, rules("Comedy", "R"))),
    ).toBe("R");
  });

  it("takesALeftoversChannelsCeilingFromTheCatalog", () => {
    expect(ceilings.of(leftovers("kids-odds-and-ends", 99))).toBe("PG");
    expect(ceilings.of(leftovers("odds-and-ends", 199))).toBeNull();
  });
});

describe("hiddenReason", () => {
  const none: PoolCounts = {
    matchedBySource: [],
    excluded: 0,
    blockedByCeiling: 0,
    episodesWithUnknownSeries: 0,
    unresolvedSources: [],
    unresolvedExclusions: [],
    collectionsSynced: true,
    heldOut: 0,
    madeForKidsOut: 0,
    filteredOut: 0,
  };
  const pool = (counts: Partial<PoolCounts>, items = 0): Pool => ({
    items: new Array(items).fill(null).map((_, i) => ({
      ...movie(idOf(i + 1)).item,
    })),
    counts: { ...none, ...counts },
  });

  it("isNullWhenTheDayHasSomething", () => {
    const withItem = pool({}, 1);
    expect(hiddenReason(withItem, withItem.items)).toBeNull();
  });

  it("followsTheReferencesPrecedence", () => {
    expect(
      hiddenReason(
        pool({ collectionsSynced: false, unresolvedSources: [0] }),
        [],
        true,
      ),
    ).toBe("CollectionsNotSynced");
    expect(hiddenReason(pool({}), [], true)).toBe("LibraryNotChosen");
    expect(hiddenReason(pool({}), [])).toBe("NoMatches");
    expect(hiddenReason(pool({ blockedByCeiling: 1, heldOut: 1 }), [])).toBe(
      "AllBlockedByCeiling",
    );
    expect(hiddenReason(pool({ heldOut: 1, madeForKidsOut: 1 }), [])).toBe(
      "NothingMadeForKids",
    );
    expect(hiddenReason(pool({ madeForKidsOut: 1, filteredOut: 1 }), [])).toBe(
      "ChildrensRatingsOnly",
    );
    expect(hiddenReason(pool({ filteredOut: 1, excluded: 1 }), [])).toBe(
      "AllFilteredOut",
    );
    expect(hiddenReason(pool({ excluded: 1 }), [])).toBe("AllExcluded");
    // Items in the pool, none of them airable that day.
    expect(hiddenReason(pool({}, 2), [])).toBe("EmptyToday");
  });
});

describe("displayName and the channel order", () => {
  it("namesAChannelByTheUsersThenTheRulesThenTheCatalogThenTheKey", () => {
    expect(
      displayName(
        custom("custom:a", 10, rules("Comedy"), { name: "Mine" }),
        StarterCatalog,
      ),
    ).toBe("Mine");
    expect(
      displayName(custom("custom:a", 10, rules("Comedy")), StarterCatalog),
    ).toBe("custom:a");
    expect(displayName(leftovers("odds-and-ends", 199), StarterCatalog)).toBe(
      StarterCatalog.leftovers.find((l) => l.key === "odds-and-ends")?.name,
    );
    expect(displayName(leftovers("retired-key", 199), StarterCatalog)).toBe(
      "retired-key",
    );
  });

  it("ordersByNumberThenIdWithTheUnnumberedLast", () => {
    const unnumbered = createLineupChannel({
      ...custom("custom:z", 1, rules("Comedy"), { state: "shelf" }),
      defaultNumber: null,
    });
    const sorted = [
      unnumbered,
      custom("custom:b", 10, rules("Comedy")),
      custom("custom:a", 10, rules("Drama")),
      custom("custom:c", 5, rules("Comedy")),
    ].sort(lineupChannelOrder);
    expect(sorted.map((c) => c.id.value)).toEqual([
      "custom:c",
      "custom:a",
      "custom:b",
      "custom:z",
    ]);
  });
});

describe("channelDaysAsync", () => {
  const lineup = lineupOf(
    custom("custom:b", 120, rules("Drama")),
    custom("custom:a", 110, rules("Comedy")),
    custom("custom:later", 115, rules("Comedy"), { onSinceMs: AT + DAY }),
    custom("custom:off", 105, rules("Comedy"), { state: "shelf" }),
    leftovers("odds-and-ends", 199),
    leftovers("more-odds", 198),
  );
  const read = (cutoffMs: bigint) => ({ ...library(), cutoffMs });
  /** A clock that moves 100 ms per read: with the default budget every step ends in a pause. */
  const busy = () => {
    let t = 0;
    return () => (t += 100);
  };

  it("builds exactly the days the sync build does, in the same order", async () => {
    const sync = channelDays(lineup, AT, read, { extrasFromMs: null });
    const paced = await channelDaysAsync(
      lineup,
      AT,
      read,
      { extrasFromMs: null },
      { pause: () => Promise.resolve(), now: busy() },
    );
    expect(paced).toEqual(sync);
    expect(paced.map((d) => d.channel.id.value)).toEqual(
      sync.map((d) => d.channel.id.value),
    );
  });

  it("pauses after each channel's day when the budget is spent at every step, and after the first day, not before it", async () => {
    const sync = channelDays(lineup, AT, read, { extrasFromMs: null });
    const built: number[] = [];
    let pauses = 0;
    await channelDaysAsync(
      lineup,
      AT,
      (cutoffMs) => {
        built.push(pauses);
        return read(cutoffMs);
      },
      { extrasFromMs: null },
      {
        pause: () => {
          pauses += 1;
          return Promise.resolve();
        },
        now: busy(),
      },
    );
    // One pause per channel with a day (the later-starting one has an empty day and counts).
    expect(pauses).toBe(sync.length);
    // The snapshot is read by the first channel's day, before the first pause.
    expect(built[0]).toBe(0);
  });

  it("stops at the next step when the work is given up, and throws StepsCancelled", async () => {
    let live = true;
    let pauses = 0;
    const done = channelDaysAsync(
      lineup,
      AT,
      read,
      { extrasFromMs: null },
      {
        pause: () => {
          pauses += 1;
          live = false;
          return Promise.resolve();
        },
        now: busy(),
        isLive: () => live,
      },
    );
    await expect(done).rejects.toBeInstanceOf(StepsCancelled);
    expect(pauses).toBe(1);
  });

  it("a build that throws rejects, and the sync build throws the same", async () => {
    const boom = (): never => {
      throw new Error("synthetic");
    };
    expect(() => channelDays(lineup, AT, boom, { extrasFromMs: null })).toThrow(
      "synthetic",
    );
    await expect(
      channelDaysAsync(
        lineup,
        AT,
        boom,
        { extrasFromMs: null },
        { pause: () => Promise.resolve(), now: busy() },
      ),
    ).rejects.toThrow("synthetic");
  });
});

describe("channelDaysAsync over a large library", () => {
  // Several chunks of items, so a whole-library pass is more than one step. Comedies and dramas alternate.
  const count = POOL_STEP_ITEMS * 6;
  const lineup = lineupOf(
    custom("custom:b", 120, rules("Drama")),
    custom("custom:a", 110, rules("Comedy")),
    leftovers("odds-and-ends", 199),
  );
  const items = Array.from({ length: count }, (_, i) =>
    movie(idOf(i + 1), {
      genres: [i % 2 === 0 ? "Comedy" : "Drama"],
      rating: "G",
    }),
  );

  it("never visits more than one chunk of items between steps, and builds the sync days", async () => {
    let reads = 0;
    const counted = new Proxy(items, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    const plain = (cutoffMs: bigint) => ({ ...snapshot({ items }), cutoffMs });
    const watched = (cutoffMs: bigint) => ({
      ...snapshot({ items: counted }),
      cutoffMs,
    });
    const sync = channelDays(lineup, AT, plain, { extrasFromMs: null });

    const perStep: number[] = [];
    const observer: StepObserver = {
      step: () => {
        perStep.push(reads);
        reads = 0;
      },
      end: () => undefined,
    };
    let t = 0;
    const paced = await channelDaysAsync(
      lineup,
      AT,
      watched,
      { extrasFromMs: null },
      {
        pause: () => Promise.resolve(),
        now: () => (t += 1),
        observe: () => observer,
      },
    );
    expect(paced).toEqual(sync);
    // Several pool passes ran, each cut into chunks.
    expect(perStep.length).toBeGreaterThan(count / POOL_STEP_ITEMS);
    expect(Math.max(...perStep)).toBeLessThanOrEqual(POOL_STEP_ITEMS);
  });
});
