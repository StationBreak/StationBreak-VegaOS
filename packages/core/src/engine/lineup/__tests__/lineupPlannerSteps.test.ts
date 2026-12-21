// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { type RuleSnapshot } from "../../../model/types";
import { SERVER, USER } from "../../../testing/catalogFixtures";
import { nextDayStart, onKeys } from "../../../testing/plannerFixtures";
import {
  NAMES,
  PLANNER_CASES,
  planSyncWith,
  type Plan,
} from "../../../testing/plannerCases";
import { stableHash } from "../../../testing/stableHash";
import { syntheticSnapshot } from "../../../synthetic/syntheticSnapshot";
import {
  StepsCancelled,
  type StepObserver,
  type StepOptions,
} from "../../stepping";
import { POOL_STEP_ITEMS } from "../../poolEvaluator";
import { CURATION_CHUNK_ITEMS } from "../curation/chunking";
import type { Lineup } from "../lineup";
import { LineupPlanner } from "../lineupPlanner";
import { Planning } from "../planning";
import { RecipeResolver } from "../recipeResolver";
import type { StarterCatalogView } from "../recipe";
import { StarterCatalog } from "../starterCatalog";

// The planner's first choice is written once as steps (a pause between the recipes' pools, the lanes of the selection in
// chunks); `plan` drives them to the end, `planAsync` paces them. The lineups must be what the planner gave before it was
// made steppable: FROZEN holds the hashes of the plans of PLANNER_CASES made by main at commit 8dc5fbe (sync API, scratch run
// on that commit; the two small-library cases were re-frozen when the finalise threshold went, #1246), and neither the
// sync plan nor the paced one may differ. stableHash writes bigints, Maps and Sets out and
// keeps the order of arrays, Map entries and object keys; it does not see functions or undefined fields (the lineup has
// none).

// RE-FROZEN at catalog 20 (engine catch-up PR 6a, #382; the previous values were made at catalog 13 by main at 4f297ec). Every
// case moved, for these reasons only (checked by dumping every channel of every case under both catalogs and comparing): the
// lineup's `catalogVersion` is 20 (13 before); `starter:after-hours` has the widened sources of catalog 14, `starter:little-spirits`
// the sources and studios of catalog 18 and `starter:prestige` those of catalog 20, so their stored rules differ; and Prestige,
// which no longer takes every drama on the Drama genre, is on the shelf with the reason `empty` (it was on) in every library of
// these cases (the small library: `tooThin` before, `empty` now). No other channel's number, state, reason or rules moved, and
// no channel was added or removed (102 channels, 103 with the kept custom one). The leftovers names are not in a lineup.
// RE-FROZEN at catalog 32 (engine catch-up PR 6b, #382; the values before were made at catalog 20 by PR 6a). Every case moved, for
// these reasons only (checked by dumping every channel of every case under both catalogs and comparing): the lineup's
// `catalogVersion` is 32 (20 before); eleven channels join, all on the shelf with the reason `empty` (the synthetic library has
// none of their genres, tags or studios): Ink & Paint 54, Fireside 63, Wild Hours 192, Couch Premiere 194, Short Stack 198, Wrong
// Side 210, Smoke-Filled Room 272, Banners & Battlements 276, Out & About 284, Festival Circuit 380, Fjord & Fog 444; and three
// starters' stored rules differ: `snowglobe` and `always-december` (the bare `holiday` tag is gone, catalog 31) and
// `docs-and-dusters` (the Documentary genre or the biography tag, no filter, catalog 32). No existing channel's number, state or
// reason moved and the number of channels that are on is the same in every case (the new ones are on the shelf); 102 channels
// before, 113 after (103 and 114 with the kept custom one). Earlier history: at catalog 20 (PR 6a) these digests moved for the
// reasons given there.
// RE-FROZEN at catalog 33 (rules format 6, Fire 0d003c5d). Every case moved for two reasons only: the lineup's
// `catalogVersion` is 33 and the starters' rules say 6 (with both switched off, the catalog 32 digests still match).
// RE-FROZEN at catalog 34 (rules format 7, Fire 2bb2001c): `catalogVersion` is 34 and the starters' rules say 7 (with
// both switched off, the catalog 33 digests still match).
const FROZEN: Record<string, string> = {
  "first plan, 600 items": "29cc5d2966047432:175590",
  "first plan, 1500 items": "7bde0ab90c67d37d:175582",
  "first plan with a kept (custom) channel": "15eb6c2d7853ca87:176271",
  "collections not synced and not waited for (withoutCollections)":
    "7bde0ab90c67d37d:175582",
  "collections not synced and waited for: nothing on yet (unfinalised early return)":
    "1d3b5ea29826e7a5:235",
  "a small library (it finalises too, #1246)": "3b21705d588cc5db:175688",
  "a small library planned again against a big library (a refresh of the finalised lineup)":
    "9f53563dbe33719e:175783",
  "a refresh that changes the lineup (a smaller library, 60 days on)":
    "b0e667ec3e295fe0:176469",
};

// The lineup gained `movedNotices` (empty unless the floor migration moved a channel, #1097). FROZEN was made before the field
// existed, so a lineup with none is hashed without it: every digest below still proves the rest of the lineup is unchanged. A
// lineup with notices is hashed whole (none of the frozen cases has one: that would be a real change).
const frozenHash = (lineup: Lineup): string => {
  if (lineup.movedNotices.length > 0) return stableHash(lineup);
  const { movedNotices: _none, ...rest } = lineup;
  void _none;
  return stableHash(rest);
};

/** The finest slicing there is: a pause at every step. A device gets coarser slices (the budget decides); this is not it. */
const everyStep = (): StepOptions => {
  let t = 0;
  return { pause: () => Promise.resolve(), now: () => (t += 100) };
};

const planSync: Plan = (current, snap, nowMs, options) =>
  planSyncWith(current, snap, nowMs, options, LineupPlanner);

const planPaced =
  (stepOptions: StepOptions = everyStep()): Plan =>
  (current, snap, nowMs, options) =>
    LineupPlanner.planAsync(
      current,
      SERVER,
      USER,
      0,
      snap,
      NAMES,
      nowMs,
      nextDayStart(nowMs),
      stepOptions,
      options,
    );

const keyOf = (c: Lineup["channels"][number]): string =>
  c.source.kind === "starter" ? c.source.recipeKey : "";

describe("the planner gives what it gave before it was made steppable", () => {
  it.each(PLANNER_CASES.map((c) => [c.name, c] as const))(
    "%s: sync and paced both equal the frozen fixture",
    async (name, planCase) => {
      const synced = await planCase.run(planSync);
      expect(synced.movedNotices).toEqual([]);
      expect(frozenHash(synced)).toBe(FROZEN[name]);
      expect(frozenHash(await planCase.run(planPaced()))).toBe(FROZEN[name]);
    },
  );

  it("the cases are not all the same lineup, and the refresh case changes the lineup", () => {
    expect(new Set(Object.values(FROZEN)).size).toBeGreaterThanOrEqual(6);
    expect(
      FROZEN[
        "a refresh that changes the lineup (a smaller library, 60 days on)"
      ],
    ).not.toBe(FROZEN["first plan, 1500 items"]);
  });
});

describe("planAsync", () => {
  const snap = syntheticSnapshot(1500);
  const NOW = 1n;

  it("two plans running at once on DIFFERENT snapshots and times each equal their own sync plan", async () => {
    const real = (): StepOptions => ({
      pause: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
      now: everyStep().now,
    });
    const small = syntheticSnapshot(600);
    const [a, b] = await Promise.all([
      planPaced(real())(null, snap, NOW),
      planPaced(real())(null, small, 7n),
    ]);
    expect(stableHash(a)).toBe(stableHash(await planSync(null, snap, NOW)));
    expect(stableHash(b)).toBe(stableHash(await planSync(null, small, 7n)));
    expect(stableHash(a)).not.toBe(stableHash(b));
  });

  it("is cancelled at its next step: StepsCancelled, and exactly the pauses made; the next plan is the frozen one", async () => {
    let live = true;
    let pauses = 0;
    await expect(
      planPaced({
        pause: () => {
          pauses += 1;
          if (pauses === 3) live = false;
          return Promise.resolve();
        },
        now: everyStep().now,
        isLive: () => live,
      })(null, snap, NOW),
    ).rejects.toBeInstanceOf(StepsCancelled);
    expect(pauses).toBe(3);
    expect(frozenHash(await planPaced()(null, snap, NOW))).toBe(
      FROZEN["first plan, 1500 items"],
    );
  });

  describe("only reads its inputs", () => {
    /** A read-only view: any write, delete or Map/Set mutation through it throws. Reads give read-only views too. */
    function readOnly<T>(value: T): T {
      if (typeof value !== "object" || value === null) return value;
      const isCollection = value instanceof Map || value instanceof Set;
      return new Proxy(value as object, {
        get(target, prop) {
          const got = Reflect.get(
            target,
            prop,
            isCollection ? target : target,
          ) as unknown;
          if (
            isCollection &&
            ["set", "add", "delete", "clear"].includes(String(prop))
          ) {
            return () => {
              throw new Error(
                `write through a read-only view: ${String(prop)}`,
              );
            };
          }
          if (typeof got === "function")
            return (got as (...a: unknown[]) => unknown).bind(target);
          return readOnly(got);
        },
        set() {
          throw new Error("write through a read-only view");
        },
        deleteProperty() {
          throw new Error("delete through a read-only view");
        },
        defineProperty() {
          throw new Error("define through a read-only view");
        },
      }) as T;
    }

    it("a read-only view of the snapshot plans the frozen lineup, sync and paced (no write, no Map or Set mutation)", async () => {
      const view = readOnly(syntheticSnapshot(1500));
      expect(frozenHash(await planSync(null, view, NOW))).toBe(
        FROZEN["first plan, 1500 items"],
      );
      expect(frozenHash(await planPaced()(null, view, NOW))).toBe(
        FROZEN["first plan, 1500 items"],
      );
    });

    it("the snapshot is structurally the same before and after a paced plan", async () => {
      const mine = syntheticSnapshot(1500);
      const before = stableHash(mine);
      await planPaced()(null, mine, NOW);
      expect(stableHash(mine)).toBe(before);
    });
  });

  describe("the slices between pauses", () => {
    /** Item reads between two steps (not pauses): a step is the most the planner does without giving the thread back. */
    function stepsOf(source: RuleSnapshot) {
      const { counted, readsOf } = counting(source);
      const perStep: number[] = [];
      let mark = 0;
      const observer: StepObserver = {
        step: () => {
          perStep.push(readsOf() - mark);
          mark = readsOf();
        },
        end: () => {
          perStep.push(readsOf() - mark);
        },
      };
      let t = 0;
      const stepOptions: StepOptions = {
        pause: () => Promise.resolve(),
        now: () => (t += 1),
        observe: () => observer,
      };
      return { counted, perStep, stepOptions };
    }

    function counting(source: RuleSnapshot) {
      let reads = 0;
      const counted = {
        ...source,
        items: new Proxy(source.items as unknown[], {
          get(target, prop, receiver) {
            if (typeof prop === "string" && /^\d+$/.test(prop)) reads += 1;
            return Reflect.get(target, prop, receiver) as unknown;
          },
        }) as unknown as RuleSnapshot["items"],
      };
      return { counted, readsOf: () => reads };
    }

    // A first choice and a refresh of a finalised lineup: both pass over the library once per recipe's pool.
    it.each([
      ["a first plan", null],
      ["a refresh of a finalised lineup", "finalised"],
    ] as const)(
      "%s reads at most one chunk of items between two steps, and plans the sync lineup",
      async (_name, start) => {
        const library = syntheticSnapshot(1500);
        const first =
          start === null
            ? null
            : await planSync(null, syntheticSnapshot(40), NOW);
        const now = start === null ? NOW : 2n;
        const sync = await planSync(first, library, now);
        const { counted, perStep, stepOptions } = stepsOf(library);
        const paced = await planPaced(stepOptions)(first, counted, now);
        expect(frozenHash(paced as Lineup)).toBe(frozenHash(sync as Lineup));
        expect(perStep.length).toBeGreaterThan(
          library.items.length / POOL_STEP_ITEMS,
        );
        expect(Math.max(...perStep)).toBeLessThanOrEqual(
          Math.max(POOL_STEP_ITEMS, CURATION_CHUNK_ITEMS),
        );
      },
    );
  });

  describe("the resolves", () => {
    // A recipe is resolved by matching it against every name the library holds, which on a Fire TV stick was 2.3 s for the
    // whole catalog in one slice (#462). Each resolve is its own step: counted between two steps (`Planning.resolve` keeps what it resolved, so the resolver itself is counted), never more than one.
    function resolvesPerStep(
      run: (o: StepOptions) => Promise<unknown> | unknown,
    ) {
      const spy = jest.spyOn(RecipeResolver, "resolve");
      const perStep: number[] = [];
      let mark = 0;
      const observer: StepObserver = {
        step: () => {
          perStep.push(spy.mock.calls.length - mark);
          mark = spy.mock.calls.length;
        },
        end: () => {
          perStep.push(spy.mock.calls.length - mark);
        },
      };
      let t = 0;
      return Promise.resolve(
        run({
          pause: () => Promise.resolve(),
          now: () => (t += 1),
          observe: () => observer,
        }),
      ).then(() => {
        const total = spy.mock.calls.length;
        spy.mockRestore();
        return { perStep, total };
      });
    }

    const library = syntheticSnapshot(600);

    it("a first plan resolves each recipe in a step of its own, and plans the frozen lineup", async () => {
      const { perStep, total } = await resolvesPerStep((o) =>
        planPaced(o)(null, library, NOW),
      );
      expect(total).toBeGreaterThanOrEqual(StarterCatalog.recipes.length);
      expect(Math.max(...perStep)).toBeLessThanOrEqual(1);
      expect(frozenHash(await planPaced()(null, library, NOW))).toBe(
        FROZEN["first plan, 600 items"],
      );
    });

    it("a refresh of a finalised lineup resolves each channel's recipe in a step of its own, and plans the sync lineup", async () => {
      const first = await planSync(null, syntheticSnapshot(40), NOW);
      const sync = await planSync(first, library, 2n);
      let paced: Lineup | undefined;
      const { perStep, total } = await resolvesPerStep(async (o) => {
        paced = (await planPaced(o)(first, library, 2n)) as Lineup;
      });
      expect(total).toBeGreaterThan(0);
      expect(Math.max(...perStep)).toBeLessThanOrEqual(1);
      expect(frozenHash(paced as Lineup)).toBe(frozenHash(sync as Lineup));
    });

    it("a refresh onto a newer catalog resolves the added recipes one to a step too", async () => {
      const catalog = (keep: number, version: number): StarterCatalogView => ({
        ...StarterCatalog,
        version,
        recipes: StarterCatalog.recipes.slice(0, keep),
      });
      const older = catalog(
        StarterCatalog.recipes.length - 12,
        StarterCatalog.version,
      );
      const newer = catalog(
        StarterCatalog.recipes.length,
        StarterCatalog.version + 1,
      );
      const first = await planSyncWith(
        null,
        library,
        NOW,
        { catalog: older },
        LineupPlanner,
      );
      const sync = await planSyncWith(
        first,
        library,
        2n,
        { catalog: newer },
        LineupPlanner,
      );
      let paced: Lineup | undefined;
      const { perStep } = await resolvesPerStep(async (o) => {
        paced = (await planPaced(o)(first, library, 2n, {
          catalog: newer,
        })) as Lineup;
      });
      expect(Math.max(...perStep)).toBeLessThanOrEqual(1);
      expect(frozenHash(paced as Lineup)).toBe(frozenHash(sync as Lineup));
      expect(sync.channels.length).toBeGreaterThan(first.channels.length);
    });
  });

  // The two small-library hashes were REGENERATED when the finalise threshold went (#1246): the old "a library too small to
  // finalise" hash was the empty lineup's. These say what the new ones mean, so the re-freeze can be checked by reading.
  const SMALL = "a small library (it finalises too, #1246)";
  const REFRESHED =
    "a small library planned again against a big library (a refresh of the finalised lineup)";
  const caseOf = (name: string) => {
    const found = PLANNER_CASES.find((c) => c.name === name);
    if (found === undefined) throw new Error(name);
    return found;
  };
  const planningOf = (snap: RuleSnapshot, nowMs: bigint) =>
    new Planning({
      serverId: SERVER,
      offset: 0,
      snapshot: snap,
      collections: NAMES,
      catalog: StarterCatalog,
      nowMs,
      boundaryMs: nextDayStart(nowMs),
    });
  const fillingStarters = (snap: RuleSnapshot, nowMs: bigint): Set<string> => {
    const planning = planningOf(snap, nowMs);
    const candidates = StarterCatalog.recipes
      .filter((r) => !r.optIn)
      .map((r) => [r, planning.resolve(r)] as const);
    return new Set(planning.ranked(candidates).map((r) => r.key));
  };

  it("the small-library case finalises: the on-channels are the leftovers plus the one starter that qualifies", async () => {
    const lineup = await caseOf(SMALL).run(planSync);
    expect(lineup.finalised).toBe(true);
    const leftovers = StarterCatalog.leftovers.map((l) => l.key);
    const fills = fillingStarters(syntheticSnapshot(40), 1n);
    // The first choice is the curation's selection, which is stricter than runtime alone (starport fills 12 hours but is
    // left off): so the on-starters are a subset of the filling ones, and here exactly one.
    const starters = [...onKeys(lineup)].filter((k) => !leftovers.includes(k));
    expect(starters).toEqual(["rabbit-ears"]);
    expect(starters.every((k) => fills.has(k))).toBe(true);
    expect(onKeys(lineup)).toEqual(new Set([...leftovers, ...starters]));
    expect(leftovers.every((k) => onKeys(lineup).has(k))).toBe(true);
  });

  it("the refresh case: the big library switches the starters that now fill on, from the boundary", async () => {
    const small = await caseOf(SMALL).run(planSync);
    const refreshed = await caseOf(REFRESHED).run(planSync);
    expect(refreshed.finalised).toBe(true);
    const before = onKeys(small);
    const boundary = nextDayStart(2n);
    const fresh = refreshed.channels.filter(
      (c) =>
        c.state === "on" &&
        c.source.kind === "starter" &&
        !before.has(keyOf(c)),
    );
    expect(fresh.length).toBeGreaterThan(0);
    for (const c of fresh) expect(c.onSinceMs).toBe(boundary);
    // What aired already keeps its place.
    for (const k of before) expect(onKeys(refreshed).has(k)).toBe(true);
  });
});
