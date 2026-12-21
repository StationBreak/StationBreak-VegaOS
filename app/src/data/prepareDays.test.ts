import {
  canonicalId,
  CollectionNames,
  type RuleSnapshot,
} from "@stationbreak/core/src/model/types";
import { StepsCancelled } from "@stationbreak/core/src/engine/stepping";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import { snapshotOf } from "../runEngine";
import { planAndBuild } from "./plan";
import { runEngine } from "../runEngine";
import { currentDays, earliestEnd, nextBoundary } from "./liveDays";
import { stableHash } from "./testing/stableHash";

// The next day can be built ahead, in the background, paused between steps: `prepareDays(atMs)` keeps what it built, and
// `daysAt` hands it back for any moment its days hold, building synchronously (as it always did) when it has nothing. What
// `daysAt` gives must never depend on whether the day was prepared.

const ARGS = {
  server: canonicalId("5e".padStart(32, "0")),
  user: canonicalId("5f".padStart(32, "0")),
  nowMs: 1_794_427_200_000n,
  offsetMinutes: -300,
  collectionNames: new CollectionNames(new Map()),
  clock: () => 0,
};
const HOUR = 3_600_000n;

const busy = () => {
  let t = 0;
  return () => (t += 100);
};
const pacing = (over: Record<string, unknown> = {}) => ({
  pause: () => Promise.resolve(),
  now: busy(),
  ...over,
});

/** A plan whose snapshot's item reads are counted: a day built from the snapshot reads items, one handed back reads none. */
function counted() {
  const { snapshot, names } = snapshotOf(new SyntheticLibrary(1500));
  let reads = 0;
  const watched: RuleSnapshot = {
    ...snapshot,
    items: new Proxy(snapshot.items as unknown[], {
      get(target, prop, receiver) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) reads += 1;
        return Reflect.get(target, prop, receiver) as unknown;
      },
    }) as unknown as RuleSnapshot["items"],
  };
  const planned = planAndBuild(watched, names, ARGS);
  // The reference: the same lineup, never prepared.
  const reference = planAndBuild(snapshot, names, ARGS);
  return {
    planned,
    reference,
    readsSince: (mark: number) => reads - mark,
    mark: () => reads,
  };
}

describe("prepareDays", () => {
  const boundaryOf = (days: Parameters<typeof nextBoundary>[0]): bigint => {
    const b = nextBoundary(days);
    if (b === null) throw new Error("setup");
    return b;
  };

  it("builds nothing until asked: daysAt of a later day is a synchronous build, exactly as before", () => {
    const { planned, reference, mark, readsSince } = counted();
    const boundary = boundaryOf(planned.days);
    const before = mark();
    const got = planned.daysAt(boundary);
    expect(readsSince(before)).toBeGreaterThan(0);
    expect(stableHash(got)).toBe(stableHash(reference.daysAt(boundary)));
  });

  it("a prepared day is handed back without a build, and is the day a sync build gives, at the boundary and later in that day", async () => {
    const { planned, reference, mark, readsSince } = counted();
    const boundary = boundaryOf(planned.days);
    await planned.prepareDays?.(boundary, pacing());
    for (const hours of [0n, 1n, 7n, 13n]) {
      const at = boundary + hours * HOUR;
      const before = mark();
      const got = planned.daysAt(at);
      expect({ hours, built: readsSince(before) }).toEqual({ hours, built: 0 });
      expect(stableHash(got)).toBe(stableHash(reference.daysAt(at)));
    }
  });

  it("the rollover (currentDays at a moment past the held day) and the guide's next day (`daysAt` at the boundary) find it without a build", async () => {
    const { planned, reference, mark, readsSince } = counted();
    const boundary = boundaryOf(planned.days);
    await planned.prepareDays?.(boundary, pacing());
    const before = mark();
    const rolled = currentDays(
      planned.days,
      planned.daysAt,
      Number(boundary + 2n * HOUR),
    );
    const following = planned.daysAt(boundary);
    expect(readsSince(before)).toBe(0);
    expect(stableHash(rolled)).toBe(
      stableHash(
        currentDays(
          reference.days,
          reference.daysAt,
          Number(boundary + 2n * HOUR),
        ),
      ),
    );
    expect(stableHash(following)).toBe(stableHash(reference.daysAt(boundary)));
  });

  it("the guide's next day is built paced, yields at least once per channel's day, and equals the sync build", async () => {
    const { planned, reference, mark, readsSince } = counted();
    const boundary = boundaryOf(planned.days);
    let pauses = 0;
    await planned.prepareDays?.(boundary, {
      pause: () => {
        pauses += 1;
        return Promise.resolve();
      },
      now: busy(),
    });
    expect(pauses).toBeGreaterThanOrEqual(
      planned.days.filter((d) => d.hidden === null).length,
    );
    const before = mark();
    const got = planned.daysAt(boundary);
    expect(readsSince(before)).toBe(0);
    expect(got.length).toBeGreaterThan(0);
    expect(stableHash(got)).toBe(stableHash(reference.daysAt(boundary)));
  });

  it("a moment before the prepared day, or past it, is not served from it (a build, equal to the reference)", async () => {
    const { planned, reference, mark, readsSince } = counted();
    const boundary = boundaryOf(planned.days);
    await planned.prepareDays?.(boundary, pacing());
    for (const at of [boundary - HOUR, boundary + 30n * HOUR]) {
      const before = mark();
      const got = planned.daysAt(at);
      expect(readsSince(before)).toBeGreaterThan(0);
      expect(stableHash(got)).toBe(stableHash(reference.daysAt(at)));
    }
  });

  it("a build asked for while it is being prepared is the sync build and equals the reference; the prepared day arrives after", async () => {
    const { planned, reference } = counted();
    const boundary = boundaryOf(planned.days);
    let during: unknown = null;
    await planned.prepareDays?.(boundary, {
      pause: () => {
        during ??= planned.daysAt(boundary);
        return Promise.resolve();
      },
      now: busy(),
    });
    expect(stableHash(during)).toBe(stableHash(reference.daysAt(boundary)));
    expect(stableHash(planned.daysAt(boundary))).toBe(
      stableHash(reference.daysAt(boundary)),
    );
  });

  it("served or built, what daysAt gives is what a never-prepared run gives: every 6 hours over two days and one millisecond either side of each day's start and end", async () => {
    const { planned, reference } = counted();
    const boundary = boundaryOf(planned.days);
    await planned.prepareDays?.(boundary, pacing());
    const moments = new Set<bigint>();
    for (
      let t = boundary - 6n * HOUR;
      t <= boundary + 48n * HOUR;
      t += 2n * HOUR
    )
      moments.add(t);
    for (const day of reference.days) {
      for (const edge of [day.day.startMs, day.day.endMs, boundary]) {
        for (const d of [-1n, 0n, 1n]) moments.add(edge + d);
      }
    }
    for (const at of [...moments].sort((a, b) => (a < b ? -1 : 1))) {
      expect({ at, days: stableHash(planned.daysAt(at)) }).toEqual({
        at,
        days: stableHash(reference.daysAt(at)),
      });
    }
  });

  it("the first moment the days are stale is the earliest end, and that is what is prepared for (a build there is a hit)", async () => {
    const { planned, mark, readsSince } = counted();
    const end = earliestEnd(planned.days);
    expect(end).toBe(boundaryOf(planned.days));
    await planned.prepareDays?.(end as bigint, pacing());
    const before = mark();
    planned.daysAt(end as bigint);
    expect(readsSince(before)).toBe(0);
  });

  it("an older preparation that finishes after a newer one does not overwrite it", async () => {
    const { planned } = counted();
    const boundary = boundaryOf(planned.days);
    let releaseOld: () => void = () => undefined;
    const old = planned.prepareDays?.(boundary, {
      pause: () =>
        new Promise<void>((resolve) => {
          releaseOld = resolve;
        }),
      now: busy(),
    });
    // The newer one starts after the older and finishes first.
    await planned.prepareDays?.(boundary + HOUR, pacing());
    const newer = planned.daysAt(boundary + HOUR);
    releaseOld();
    // The older one now runs on, pausing at every step: release each pause until it has ended (a pass over the library
    // pauses every chunk of items, so no fixed count of releases is enough).
    let ended = false;
    const finished = old?.catch(() => undefined).then(() => (ended = true));
    for (let i = 0; i < 1_000_000 && !ended; i++) {
      await Promise.resolve();
      releaseOld();
    }
    await finished;
    expect(planned.daysAt(boundary + HOUR)).toBe(newer);
  });

  it("prepared days are released once a later day is asked for", async () => {
    const { planned, mark, readsSince } = counted();
    const boundary = boundaryOf(planned.days);
    await planned.prepareDays?.(boundary, pacing());
    planned.daysAt(boundary + 30n * HOUR);
    // Back at the boundary: the prepared days were released by the later request, so this is a build again (and still right).
    const before = mark();
    planned.daysAt(boundary);
    expect(readsSince(before)).toBeGreaterThan(0);
  });

  it("every way of getting a result can build ahead (runEngine, a replan, and the rest)", async () => {
    const run = runEngine({
      librarySize: 400,
      nowMs: 1_794_427_200_000n,
      offsetMinutes: 0,
      clock: () => 0,
    });
    expect(typeof run.prepareDays).toBe("function");
    expect(
      typeof (await run.replanAsync([], 1_794_427_200_000n)).prepareDays,
    ).toBe("function");
  });

  describe("a run that is given up", () => {
    it("stops at its next step and keeps nothing: StepsCancelled, and the next daysAt builds", async () => {
      const { planned, mark, readsSince } = counted();
      const boundary = boundaryOf(planned.days);
      let live = true;
      let pauses = 0;
      await expect(
        planned.prepareDays?.(boundary, {
          pause: () => {
            pauses += 1;
            live = false;
            return Promise.resolve();
          },
          now: busy(),
          isLive: () => live,
        }),
      ).rejects.toBeInstanceOf(StepsCancelled);
      expect(pauses).toBe(1);
      const before = mark();
      planned.daysAt(boundary);
      expect(readsSince(before)).toBeGreaterThan(0);
    });

    it("given up during the final slice (isLive false from the last pause on) keeps nothing", async () => {
      const { planned, mark, readsSince } = counted();
      const boundary = boundaryOf(planned.days);
      // A first run counts the pauses.
      const count = counted();
      let total = 0;
      await count.planned.prepareDays?.(boundaryOf(count.planned.days), {
        pause: () => {
          total += 1;
          return Promise.resolve();
        },
        now: busy(),
      });
      let pauses = 0;
      let live = true;
      await expect(
        planned.prepareDays?.(boundary, {
          pause: () => {
            pauses += 1;
            if (pauses === total) live = false;
            return Promise.resolve();
          },
          now: busy(),
          isLive: () => live,
        }),
      ).rejects.toBeInstanceOf(StepsCancelled);
      const before = mark();
      planned.daysAt(boundary);
      expect(readsSince(before)).toBeGreaterThan(0);
    });

    it("given up only AFTER the last step (the screen left while the last slice ran) writes nothing", async () => {
      // With a pause at every step, a run of P pauses has P + 1 steps; the driver checks liveness before each of them (P + 1
      // checks), and the store checks once more, after the last step (check P + 2: the one that decides to keep the result).
      const count = counted();
      let pauses = 0;
      await count.planned.prepareDays?.(boundaryOf(count.planned.days), {
        pause: () => {
          pauses += 1;
          return Promise.resolve();
        },
        now: busy(),
      });
      const { planned, mark, readsSince } = counted();
      const boundary = boundaryOf(planned.days);
      let checks = 0;
      await expect(
        planned.prepareDays?.(boundary, {
          ...pacing(),
          // True for every check of the steps, false for the one that decides whether to keep the result.
          isLive: () => {
            checks += 1;
            return checks < pauses + 2;
          },
        }),
      ).rejects.toBeInstanceOf(StepsCancelled);
      expect(checks).toBe(pauses + 2);
      const before = mark();
      planned.daysAt(boundary);
      expect(readsSince(before)).toBeGreaterThan(0);
      // And a run that stays live keeps its day.
      await planned.prepareDays?.(boundary, pacing());
      const kept = mark();
      planned.daysAt(boundary);
      expect(readsSince(kept)).toBe(0);
    });
  });
});
