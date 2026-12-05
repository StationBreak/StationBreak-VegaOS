// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleSnapshot } from "../../../../model/types";
import { stableHash } from "../../../../testing/stableHash";
import { runAsync, runSync, StepsCancelled } from "../../../stepping";
import { Chunker, CURATION_CHUNK_ITEMS } from "../chunking";
import { Curation, type CurationChannel } from "../curation";
import { LaneBuilder } from "../curationLanes";
import { Selection } from "../selection";
import { Titles, type Title } from "../titles";
import { curationWorld } from "../../../../testing/curationWorld";

// The curation's long loops are written once as generators that yield about every CURATION_CHUNK_ITEMS items; the sync calls
// drive them to the end, the async ones pause between steps. Two things are pinned here: that the result is the OLD code's
// (a frozen fixture captured before the loops became generators: sync equal to steps proves nothing about that) and that the
// slices between yields stay bounded.

// Captured from commit 01b05a4 (main before the curation was made steppable), curationWorld(700, 600): 3400 snapshot items,
// the six genre channels plus an equal-score twin of Comedy (the tie goes to the lower number) and a Drama channel whose
// pool lists its first 50 items twice, a realistic mix of ratings. Hashes of the values, not of the code that made them.
const FROZEN = {
  titles: "7a4b9d443099a375:275982",
  // Self-derived from this port's own output (Fire has no such digest): it only guards against change, it is not a Fire value.
  titleFacts: "824916db8e4993ab:61313",
  pools: "1b49c54e54901ee1:2130563",
  homes: "40900114bbaea527:1019",
  on: "17c578c89039350d:25",
  shelf: "814426ec673ccdf7:75",
} as const;

const world = curationWorld(700, 600);
const ROOM = 4;

/** A pacing that pauses at every step, with a clock that moves. */
const everyStep = () => {
  let t = 0;
  return {
    pause: () => Promise.resolve(),
    now: () => (t += 100),
  };
};

function withoutNewFields(t: Title) {
  const { adultRated: _a, names: _n, ...old } = t;
  void _a;
  void _n;
  return old;
}

function fingerprint(
  snap: RuleSnapshot,
  channels: readonly CurationChannel[],
  curated: ReturnType<typeof Curation.curate>,
  selected: ReturnType<typeof Selection.select>,
) {
  const titles = Titles.of(
    snap,
    snap.items.map((e) => e.item),
  );
  return {
    // The fields this fixture was frozen with. `adultRated` and `names` (curation-3) are hashed apart, in `titleFacts`, so this
    // digest still proves the earlier fields are unchanged.
    titles: stableHash(
      [...titles.entries()].map(([k, t]) => [k, withoutNewFields(t)]),
    ),
    titleFacts: stableHash(
      [...titles.entries()].map(([k, t]) => [k, t.adultRated, t.names]),
    ),
    pools: stableHash(
      [...curated.pools.entries()].map(([k, v]) => [k.value, v]),
    ),
    homes: stableHash(
      channels.map((c) => ({
        id: c.id.value,
        stats: curated.homes.stats(c.id),
        candidates: curated.homes.candidates(c.id),
      })),
    ),
    on: stableHash([...selected.on].map((i) => i.value)),
    shelf: stableHash(
      [...selected.shelf.entries()].map(([k, v]) => [k.value, v]),
    ),
  };
}

describe("the curation gives what it gave before it was made steppable", () => {
  const { snap, channels } = world;

  it("sync (frozen fixture)", () => {
    expect(
      fingerprint(
        snap,
        channels,
        Curation.curate(snap, channels),
        Selection.select(snap, channels, new Set(), new Set(), ROOM),
      ),
    ).toEqual(FROZEN);
  });

  it("paced (frozen fixture)", async () => {
    expect(
      fingerprint(
        snap,
        channels,
        await runAsync(Curation.curateSteps(snap, channels), everyStep()),
        await runAsync(
          Selection.selectSteps(snap, channels, { room: ROOM }),
          everyStep(),
        ),
      ),
    ).toEqual(FROZEN);
  });

  it("the world has the cases it is meant to pin: a twin channel, duplicate items, enough channels on", () => {
    expect(channels.map((c) => c.id.value)).toContain("tie");
    const dup = channels.find((c) => c.id.value === "dup");
    expect(dup?.pool.length).toBeGreaterThan(snap.items.length);
    expect(
      Selection.select(snap, channels, new Set(), new Set(), ROOM).on.size,
    ).toBeGreaterThan(0);
  });
});

describe("the slices between yields stay bounded", () => {
  /** An array whose element reads are counted. */
  function counting<T>(
    array: readonly T[],
    reads: { n: number },
  ): readonly T[] {
    return new Proxy(array as T[], {
      get(target, prop, receiver) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) reads.n += 1;
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
  }

  // A loop touches an item a few times (the pool array and its snapshot entry): a small named factor, not "one".
  const READS_PER_ITEM = 3;

  /** Drives `steps` and returns the most element reads between two yields (and the tail after the last). */
  function widestSlice(
    reads: { n: number },
    steps: Generator<unknown, unknown>,
  ): number {
    let widest = 0;
    let last = reads.n;
    for (;;) {
      const next = steps.next();
      widest = Math.max(widest, reads.n - last);
      last = reads.n;
      if (next.done === true) return widest;
    }
  }

  /** A channel whose `recipe` and `kid` reads are counted: the lane build's item loop reads them once per item. */
  function countingChannel(c: CurationChannel, reads: { n: number }) {
    return new Proxy(
      { ...c, pool: counting(c.pool, reads) } as CurationChannel,
      {
        get(target, prop, receiver) {
          if (prop === "recipe" || prop === "kid") reads.n += 1;
          return Reflect.get(target, prop, receiver) as unknown;
        },
      },
    );
  }

  function counted() {
    const reads = { n: 0 };
    const snap = { ...world.snap, items: counting(world.snap.items, reads) };
    const channels = world.channels.map((c) => countingChannel(c, reads));
    return { reads, snap, channels };
  }

  it("LaneBuilder.steps (the long part of curateSteps and selectSteps): no more than a chunk of items, times the reads one item costs, between two yields", () => {
    const { reads, snap, channels } = counted();
    const widest = widestSlice(reads, LaneBuilder.steps(snap, channels));
    expect(reads.n).toBeGreaterThan(world.snap.items.length);
    expect(widest).toBeLessThanOrEqual(CURATION_CHUNK_ITEMS * READS_PER_ITEM);
    expect(widest).toBeGreaterThan(0);
  });

  it("Titles.ofSteps yields at least once per chunk of snapshot items", () => {
    const items = world.snap.items.map((e) => e.item);
    let yields = 0;
    const steps = Titles.ofSteps(world.snap, items);
    for (;;) {
      const next = steps.next();
      if (next.done === true) break;
      yields += 1;
    }
    expect(yields).toBeGreaterThanOrEqual(
      Math.floor(world.snap.items.length / CURATION_CHUNK_ITEMS),
    );
  });

  it("the chunk counter counts across loops: three short loops in a row still yield once per chunk", () => {
    const chunk = new Chunker();
    let due = 0;
    // Three loops of 400 items: no loop alone reaches a chunk, but together they are 1200 items.
    for (let loop = 0; loop < 3; loop++) {
      for (let i = 0; i < 400; i++) if (chunk.due()) due += 1;
    }
    expect(due).toBe(Math.floor(1200 / CURATION_CHUNK_ITEMS));
  });

  it("a cancelled run does no further work after the pause that cancelled it", async () => {
    const { reads, snap, channels } = counted();
    let live = true;
    let atCancel = -1;
    await expect(
      runAsync(Curation.curateSteps(snap, channels), {
        pause: () => {
          live = false;
          atCancel = reads.n;
          return Promise.resolve();
        },
        now: everyStep().now,
        isLive: () => live,
      }),
    ).rejects.toBeInstanceOf(StepsCancelled);
    expect(atCancel).toBeGreaterThan(0);
    expect(reads.n).toBe(atCancel);
  });
});

describe("the inputs are only read", () => {
  const deepFreeze = <T>(value: T): T => {
    if (
      typeof value === "object" &&
      value !== null &&
      !Object.isFrozen(value)
    ) {
      Object.freeze(value);
      for (const v of Object.values(value)) deepFreeze(v);
      if (value instanceof Map) for (const v of value.values()) deepFreeze(v);
      if (value instanceof Set) for (const v of value.values()) deepFreeze(v);
    }
    return value;
  };

  it("a frozen snapshot and frozen channels give the frozen fixture, sync and paced (nothing is mutated)", async () => {
    const frozen = curationWorld(700, 600);
    deepFreeze(frozen.snap);
    deepFreeze(frozen.channels);
    const sync = fingerprint(
      frozen.snap,
      frozen.channels,
      Curation.curate(frozen.snap, frozen.channels),
      Selection.select(
        frozen.snap,
        frozen.channels,
        new Set(),
        new Set(),
        ROOM,
      ),
    );
    expect(sync).toEqual(FROZEN);
    const paced = await runAsync(
      Curation.curateSteps(frozen.snap, frozen.channels),
      everyStep(),
    );
    expect(
      stableHash([...paced.pools.entries()].map(([k, v]) => [k.value, v])),
    ).toBe(FROZEN.pools);
  });

  it("mutating a COPY of the inputs while the run is paused changes nothing", async () => {
    const copy = curationWorld(700, 600);
    let mutated = 0;
    const paced = await runAsync(
      Curation.curateSteps(world.snap, world.channels),
      {
        pause: () => {
          // Whatever happens to another copy of the world while this run is paused is not this run's business.
          (copy.snap.items as unknown as unknown[]).length = 0;
          (copy.channels as unknown[]).length = 0;
          mutated += 1;
          return Promise.resolve();
        },
        now: everyStep().now,
      },
    );
    expect(mutated).toBeGreaterThan(0);
    expect(
      stableHash([...paced.pools.entries()].map(([k, v]) => [k.value, v])),
    ).toBe(FROZEN.pools);
  });

  it("other curations and selections made in the pauses change nothing", async () => {
    let others = 0;
    const paced = await runAsync(
      Curation.curateSteps(world.snap, world.channels),
      {
        pause: () => {
          if (others === 0) {
            Curation.curate(world.snap, world.channels.slice(0, 3));
            Selection.select(
              world.snap,
              world.channels,
              new Set(),
              new Set(),
              2,
            );
          }
          others += 1;
          return Promise.resolve();
        },
        now: everyStep().now,
      },
    );
    expect(others).toBeGreaterThan(0);
    expect(
      stableHash([...paced.pools.entries()].map(([k, v]) => [k.value, v])),
    ).toBe(FROZEN.pools);
  });

  it("the sync and the paced build agree however the steps are cut (a pause at every step, at none)", async () => {
    for (const budgetMs of [0, 1_000_000]) {
      const got = await runAsync(
        Curation.curateSteps(world.snap, world.channels),
        {
          pause: () => Promise.resolve(),
          now: everyStep().now,
          budgetMs,
        },
      );
      expect(
        stableHash([...got.pools.entries()].map(([k, v]) => [k.value, v])),
      ).toBe(FROZEN.pools);
    }
    expect(
      runSync(Curation.curateSteps(world.snap, world.channels)).pools.size,
    ).toBeGreaterThan(0);
  });
});

describe("the chunk size", () => {
  it("is a named constant, a whole number of items", () => {
    expect(Number.isInteger(CURATION_CHUNK_ITEMS)).toBe(true);
    expect(CURATION_CHUNK_ITEMS).toBeGreaterThan(0);
  });
});
