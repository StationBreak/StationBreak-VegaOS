import {
  canonicalId,
  CollectionNames,
  type RuleSnapshot,
} from "@stationbreak/core/src/model/types";
import { StepsCancelled } from "@stationbreak/core/src/engine/stepping";
import { SyntheticLibrary } from "@stationbreak/core/src/testing/syntheticLibrary";
import { snapshotOf } from "../runEngine";
import { planAndBuild } from "./plan";
import { currentDays, followingDays, nextBoundary } from "./liveDays";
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

  it("the rollover (currentDays at a moment past the held day) and the guide's followingDays find it without a build", async () => {
    const { planned, reference, mark, readsSince } = counted();
    const boundary = boundaryOf(planned.days);
    await planned.prepareDays?.(boundary, pacing());
    const before = mark();
    const rolled = currentDays(
      planned.days,
      planned.daysAt,
      Number(boundary + 2n * HOUR),
    );
    const following = followingDays(planned.days, planned.daysAt);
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
    expect(stableHash(following)).toBe(
      stableHash(followingDays(reference.days, reference.daysAt)),
    );
  });

  it("the guide's next day (`nextDays`) is the prepared one", async () => {
    const { planned, reference, mark, readsSince } = counted();
    await planned.prepareDays?.(boundaryOf(planned.days), pacing());
    const before = mark();
    const got = planned.nextDays();
    expect(readsSince(before)).toBe(0);
    expect(stableHash(got)).toBe(stableHash(reference.nextDays()));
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
