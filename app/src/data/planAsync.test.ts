import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { StepsCancelled } from "@stationbreak/core/src/engine/stepping";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import { snapshotOf } from "../runEngine";
import {
  BACKGROUND_BUDGET_MS,
  LOAD_BUDGET_MS,
  planAndBuild,
  planAndBuildAsync,
} from "./plan";
import { CURATION_CHUNK_ITEMS } from "@stationbreak/core/src/engine/lineup/curation/chunking";
import { stableHash } from "./testing/stableHash";
import { yieldNow } from "./yieldNow";

// The days build can pause between channels (a thread monitor kills a JS thread that does not answer for seconds), and the
// pauses change nothing: the same lineup and days as the one-slice build.
const ARGS = {
  server: canonicalId("5e".padStart(32, "0")),
  user: canonicalId("5f".padStart(32, "0")),
  nowMs: 1_794_427_200_000n,
  offsetMinutes: -300,
  collectionNames: new CollectionNames(new Map()),
  clock: () => 0,
};
const LATER = ARGS.nowMs + 24n * 3_600_000n;

// Rules format 7 and catalog 34 (Fire 2bb2001c): all four digests moved at both sizes. Starters say format 7, so curated
// passes use the fair walk. Compared by building both sizes with format 7 and catalog 34 off and on: every day keeps its
// span and pool and airs nothing outside it; block order changes on 10 of 17 days (300) and 15 of 19 (1500).
// Rules format 6 and catalog 33 (Fire 0d003c5d, #398): all four digests moved at both sizes. Starters say format 6, so
// curated channels play in passes. Compared by building both sizes with format 6 and catalog 33 off and on: the same
// channels have a day over the same span and every pool is identical; block order changes on 10 of 17 days (300) and
// 15 of 19 (1500), on both days, and the guide's `nowPlaying` with it.
// Engine catch-up PR 6b (#382, catalog 21 to 32): the `lineup`, `days` and `later` digests moved at both sizes, `channels` did not
// (the guide rows are identical), and every change is accounted for (old = PR 6a, new = this change; found by dumping every
// channel, day, block list and row of both builds and comparing):
//  - lineup: 113 channels (102 before). The eleven new starters join the SHELF with the reason `empty` at their catalog numbers
//    (Ink & Paint 54, Fireside 63, Wild Hours 192, Couch Premiere 194, Short Stack 198, Wrong Side 210, Smoke-Filled Room 272,
//    Banners & Battlements 276, Out & About 284, Festival Circuit 380, Fjord & Fog 444): the synthetic library has none of their
//    genres, tags or studios. Three starters' stored rules differ: `snowglobe` and `always-december` (the bare `holiday` tag is
//    gone, catalog 31) and `docs-and-dusters` (the Documentary genre or the biography tag, no filter, catalog 32). No existing
//    channel's number, state or reason moved; 17 and 19 channels have a day, as before.
//  - days and later: EVERY field of every day is identical before and after (name, n, hidden reason, ceiling rank, pool, blocks,
//    films, weights, settings) except the `channel` each day carries. The digests move only because Docs & Dusters (the one of the
//    three starters with a day: Snowglobe and Always December are out of season) carries its new stored rules: 528 characters
//    fewer (1684 to 1156), which is exactly the 528 characters by which each `days` and `later` digest shrinks (251200 to 250672
//    at 300 items). Docs & Dusters airs the same titles in the same order (its pool and blocks are identical): the old and the new
//    rule select the same titles from the synthetic library.
//  - channels: byte-identical.
// Engine catch-up PR 6a (#382, catalog 14 to 20): ALL FOUR digests moved at both sizes, re-captured, and every changed slot is accounted
// for (old = 4f297ec, new = this change; found by dumping every channel, day, block list and row of both builds and comparing):
//  - lineup: 102 channels before and after, none added or removed. Three starters differ: `after-hours` (the widened sources of
//    catalog 14), `little-spirits` (catalog 18: the family anime tag and three theme studios replace the Anime genre and tag) and
//    `prestige` (catalog 20: no Drama source, networks as studios, a Drama filter), so their stored rules differ; and Prestige goes
//    from On to the shelf with the reason `empty` (the synthetic library has no prestige tag and none of its networks). No other
//    channel's number, state or reason moved. The lineup's `catalogVersion` is 20 (13 before).
//  - channels: the three leftovers names (Tots', Kids', Teens' Odds & Ends, catalog 15); the Prestige row (204) is gone; and the
//    `nowPlaying` of the rows whose day changed (300: 66, 130, 134, 236, 304; 1500: 110, 122, 130, 236, 304).
//  - days and later: 18 channels before, 17 after at 300 (20 and 19 at 1500): Prestige has no day. The set of titles aired is
//    IDENTICAL before and after (246 of the 300-item library, 1237 of the 1500-item one): every title Prestige aired (46 and 120)
//    is still aired, now by other channels: Docs & Dusters (+17 and +36 titles), Starport (+4, +13), Big Rumble (+6 at 300) and
//    the one to four titles each of Rabbit Ears, Flip Phone, Fresh Cut, Binge Row, Dial-Up, Neon Decade and Shag Carpet; the Kids'
//    (66) and Teens' (99) Odds & Ends pools and Odds & Ends 199 move by a few titles (+7/-2, +1/-4 at 300; +5, +2/-1, -3 at 1500)
//    as the titles they claim change. Some of the gained titles were already on another channel (as a guest), which is why more
//    than Prestige's own titles move; no title started or stopped airing. Names of the three leftovers channels are the only
//    other change in the day records. Binge Row at 300 airs the same titles in a different order. Every other channel's day is byte-identical.
// Days, channels and later were re-captured for #390 (the holds catch-up, #382: grown-up-hold-16 / kid-hold-15); the lineup hashes are
// unchanged. Only these moved, and every changed slot is accounted for (old = 9d534b6, new = this change, both sizes):
//  - Every lineup (recipes and channels) is identical, and only the channels whose pools changed have a different day (300: Family Odds &
//    Ends, Nervous Laughter, Teen Odds & Ends, Backstage Pass, Odds & Ends, Prestige; 1500: Starship Sunday, Family Odds & Ends, Nervous
//    Laughter, Teen Odds & Ends, Odds & Ends, Big Rumble). The other channels' days are equal, and `channels` differs only in `nowPlaying`.
//  - The cause is `ceilingCheck` (grown-up-hold-16, owner decision 2026-12-01): a ceiling now reads the series rating of an episode of a
//    known rated series, not its own. With only that file put back, all of the 300 result and all but one change of the 1500 result
//    return to the old one. Every episode added to a ceilinged pool has a series level within the ceiling, and no ceilinged pool holds
//    one above it; the leftovers and grown-up pools lose what those younger pools now carry.
//  - The rest (1500 only) is the tier limit of a young ceiling for custom and grown-up channels (#1108): Starship Sunday (PG) no longer
//    airs the five G/TV-G movies of the Horror genre, which the tier rule puts in the teen tier. The tier of no item changed.
// What the one-slice build gave on main BEFORE the days build was made steppable, captured from commit 6fa94e6 (the tip of
// main then, not from this code): a drift of the sync and the async build together cannot pass these. The hashes are of
// JSON text of plain values (bigint, Map and Set written out) over integer arithmetic and code-unit string order: no
// locale, collation, Intl or local-time call reaches them (grep of packages/core/src and the app's data code: none), so they
// do not move with the machine's locale or time zone.
// Engine catch-up PR 5a (#382): a Lineup gained `movedNotices` (empty unless the band-floor migration moved a channel). Only the
// `lineup` digest moved, and by exactly the 18 characters of `"movedNotices":[]` (156233 to 156251 at 300, 156217 to 156235 at
// 1500); days, channels and later are unchanged. The GOLDEN lineup hashes are kept as they were and a lineup with no notices is
// hashed without the field, so they still prove every other part of the lineup is identical. A lineup WITH notices is hashed whole
// (none of these libraries has one: nothing in them is below its band floor).
function lineupHash(lineup: ReturnType<typeof planAndBuild>["lineup"]): string {
  if (lineup.movedNotices.length > 0) return stableHash(lineup);
  const { movedNotices: _none, ...rest } = lineup;
  void _none;
  return stableHash(rest);
}

// A `ChannelDay` gained `homed` (the titles at home on it). The day hashes leave it out, so the GOLDEN ones are kept as
// they were and still prove every other part of each day is identical; `homedDays.test.ts` in core covers it.
function daysHash(days: ReturnType<typeof planAndBuild>["days"]): string {
  return stableHash(
    days.map(({ homed: _none, ...rest }) => {
      void _none;
      return rest;
    }),
  );
}

const GOLDEN = {
  300: {
    lineup: "a832e05321682cc2:177284",
    days: "b4584c5481ccef9f:250702",
    channels: "0963dad13b592249:1034",
    later: "222602e02e657a2d:253285",
  },
  1500: {
    lineup: "5e89637e6d8f4876:177268",
    days: "bef1c96235bbcecf:924740",
    channels: "1b50548ee47a763d:1164",
    later: "6d109265f2893451:923237",
  },
} as const;

/** A pacing clock that moves 100 ms per read: with the default budget every step ends in a pause. */
const busy = () => {
  let t = 0;
  return () => (t += 100);
};
const noPause = () => Promise.resolve();

describe.each([300, 1500] as const)(
  "planAndBuild on a %i-item library",
  (n) => {
    const { snapshot, names } = snapshotOf(new SyntheticLibrary(n));
    const hashes = (p: ReturnType<typeof planAndBuild>) => ({
      lineup: lineupHash(p.lineup),
      days: daysHash(p.days),
      channels: stableHash(p.channels),
      later: daysHash(p.daysAt(LATER)),
    });

    it("gives what it gave before the days build was made steppable (golden master of the sync path)", () => {
      const sync = planAndBuild(snapshot, names, ARGS);
      expect(sync.lineup.movedNotices).toEqual([]);
      expect(hashes(sync)).toEqual(GOLDEN[n]);
    });

    it("the paced build gives the same, and equals the sync build value for value", async () => {
      const sync = planAndBuild(snapshot, names, ARGS);
      const paced = await planAndBuildAsync(snapshot, names, ARGS, {
        pause: noPause,
        now: busy(),
      });
      expect(hashes(paced)).toEqual(GOLDEN[n]);
      expect(paced.days).toEqual(sync.days);
      expect(paced.lineup).toEqual(sync.lineup);
      expect(paced.channels).toEqual(sync.channels);
      expect(paced.boundaryMs).toBe(sync.boundaryMs);
    });
  },
);

describe("planAndBuildAsync", () => {
  const { snapshot, names } = snapshotOf(new SyntheticLibrary(1500));

  it("pauses after each channel's day when the budget is spent at every step", async () => {
    let pauses = 0;
    const planned = await planAndBuildAsync(snapshot, names, ARGS, {
      pause: () => {
        pauses += 1;
        return Promise.resolve();
      },
      now: busy(),
    });
    expect(planned.days.length).toBeGreaterThan(5);
    // A floor, tied to both sources of pauses with a clock that spends the budget at every step: one per channel with a day,
    // plus one per chunk of snapshot items the shared curation's title build goes through.
    expect(pauses).toBeGreaterThanOrEqual(
      planned.days.length +
        Math.floor(snapshot.items.length / CURATION_CHUNK_ITEMS),
    );
  });

  it("is paced by its own clock, never by the plan's: a plan clock that stands still changes nothing", async () => {
    let pauses = 0;
    await planAndBuildAsync(
      snapshot,
      names,
      { ...ARGS, clock: () => 0 },
      {
        pause: () => {
          pauses += 1;
          return Promise.resolve();
        },
        now: busy(),
      },
    );
    expect(pauses).toBeGreaterThan(5);
  });

  it("with nothing given it uses the app's own pause and pacing clock, and an undefined entry does not crash it", async () => {
    const planned = await planAndBuildAsync(snapshot, names, ARGS, {
      now: undefined,
      pause: undefined,
      isLive: undefined,
    });
    expect(planned.days.length).toBeGreaterThan(5);
  });

  it("stops after at most one more step when the load is given up, and throws StepsCancelled", async () => {
    let live = true;
    let pauses = 0;
    const done = planAndBuildAsync(snapshot, names, ARGS, {
      pause: () => {
        pauses += 1;
        if (pauses === 2) live = false;
        return Promise.resolve();
      },
      now: busy(),
      isLive: () => live,
    });
    await expect(done).rejects.toBeInstanceOf(StepsCancelled);
    expect(pauses).toBe(2);
  });

  it("two builds running at once on the same snapshot, pausing in turn, both give the golden days (each build's curation memo is its own)", async () => {
    const pace = () => ({
      pause: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
      now: busy(),
    });
    const [a, b] = await Promise.all([
      planAndBuildAsync(snapshot, names, ARGS, pace()),
      planAndBuildAsync(snapshot, names, { ...ARGS }, pace()),
    ]);
    expect(daysHash(a.days)).toBe(GOLDEN[1500].days);
    expect(daysHash(b.days)).toBe(GOLDEN[1500].days);
  });

  it("a build given up in the middle of its curation leaves nothing behind: the next build is the golden one", async () => {
    let live = true;
    let pauses = 0;
    await expect(
      planAndBuildAsync(snapshot, names, ARGS, {
        pause: () => {
          pauses += 1;
          // The first pauses are inside the curation (a chunk of items each), before any channel's day is done.
          if (pauses === 2) live = false;
          return Promise.resolve();
        },
        now: busy(),
        isLive: () => live,
      }),
    ).rejects.toBeInstanceOf(StepsCancelled);
    const next = await planAndBuildAsync(snapshot, names, ARGS, {
      pause: noPause,
      now: busy(),
    });
    expect(daysHash(next.days)).toBe(GOLDEN[1500].days);
  });

  it("is not disturbed by another build, a replan and a later day made while it is paused (nothing shared is mutated)", async () => {
    const expected = planAndBuild(snapshot, names, ARGS);
    let others = 0;
    const planned = await planAndBuildAsync(snapshot, names, ARGS, {
      pause: async () => {
        // A second load, a replan at another time and a later day, in the middle of the first one's pauses.
        if (others === 0) {
          planAndBuild(snapshot, names, { ...ARGS, nowMs: LATER });
          await expected.replanAsync([], LATER);
          expected.daysAt(LATER);
        }
        others += 1;
      },
      now: busy(),
    });
    expect(others).toBeGreaterThan(0);
    expect(planned.days).toEqual(expected.days);
    expect(daysHash(planned.days)).toBe(GOLDEN[1500].days);
  });
});

describe("yieldNow", () => {
  it("resolves after a timer queued before it: a macrotask, not a microtask", async () => {
    const order: string[] = [];
    setTimeout(() => order.push("timer"), 0);
    queueMicrotask(() => order.push("microtask"));
    await yieldNow();
    order.push("resumed");
    expect(order).toEqual(["microtask", "timer", "resumed"]);
  });

  it("does not use setImmediate (a microtask shim in React Native 0.83)", async () => {
    const spy = jest.spyOn(globalThis, "setImmediate");
    try {
      await yieldNow();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("the budgets", () => {
  it("are 40 ms for the load and 16 ms for the background preparation", () => {
    expect(LOAD_BUDGET_MS).toBe(40);
    expect(BACKGROUND_BUDGET_MS).toBe(16);
  });

  // A clock that moves 1 ms per read: the pauses of a run count how often the budget was spent.
  const pausesOf = async (
    budgetMs: number | undefined,
    prepare: boolean,
  ): Promise<number> => {
    const { snapshot, names } = snapshotOf(new SyntheticLibrary(300));
    let t = 0;
    let pauses = 0;
    const pacing = {
      pause: () => {
        pauses += 1;
        return Promise.resolve();
      },
      now: () => (t += 1),
    };
    // Planning itself runs with a budget too large to pause, so only the call under test counts.
    const planned = await planAndBuildAsync(snapshot, names, ARGS, {
      ...pacing,
      budgetMs: prepare ? 1_000_000_000 : budgetMs,
    });
    if (!prepare) return pauses;
    pauses = 0;
    await planned.prepareDays?.(LATER, { ...pacing, budgetMs });
    return pauses;
  };

  it("the load pauses by the load budget unless the caller gives its own", async () => {
    const byDefault = await pausesOf(undefined, false);
    expect(byDefault).toBe(await pausesOf(LOAD_BUDGET_MS, false));
    expect(byDefault).toBeLessThan(await pausesOf(1, false));
  });

  it("a viewer's change replans in the load's slices", async () => {
    const { snapshot, names } = snapshotOf(new SyntheticLibrary(300));
    let t = 0;
    let pauses = 0;
    const pacing = {
      pause: () => {
        pauses += 1;
        return Promise.resolve();
      },
      now: () => (t += 1),
    };
    const planned = await planAndBuildAsync(snapshot, names, ARGS, pacing);
    const replanPauses = async (budgetMs?: number): Promise<number> => {
      t = 0;
      pauses = 0;
      await planned.replanAsync([], ARGS.nowMs, undefined, false, {
        ...pacing,
        ...(budgetMs === undefined ? {} : { budgetMs }),
      });
      return pauses;
    };
    // A first one fills the pool caches, so the two counted ones do the same work.
    await replanPauses();
    const byDefault = await replanPauses();
    expect(byDefault).toBe(await replanPauses(LOAD_BUDGET_MS));
    expect(byDefault).toBeLessThan(await replanPauses(BACKGROUND_BUDGET_MS));
  });

  it("the background preparation pauses by its own budget, not the load's", async () => {
    const byDefault = await pausesOf(undefined, true);
    expect(byDefault).toBe(await pausesOf(BACKGROUND_BUDGET_MS, true));
    expect(byDefault).toBeGreaterThan(await pausesOf(LOAD_BUDGET_MS, true));
  });
});
