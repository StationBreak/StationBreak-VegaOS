import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/testing/syntheticLibrary";
import { snapshotOf } from "../runEngine";
import { planAndBuild, planAndBuildAsync } from "./plan";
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

describe("planAndBuildAsync", () => {
  const { snapshot, names } = snapshotOf(new SyntheticLibrary(1500));

  it("gives the same lineup, days and rows as planAndBuild on the same snapshot and clock", async () => {
    const sync = planAndBuild(snapshot, names, ARGS);
    const async = await planAndBuildAsync(snapshot, names, ARGS, () =>
      Promise.resolve(),
    );
    expect(async.lineup).toEqual(sync.lineup);
    expect(async.days).toEqual(sync.days);
    expect(async.channels).toEqual(sync.channels);
    expect(async.boundaryMs).toBe(sync.boundaryMs);
    // And its later days are the same builds.
    const later = ARGS.nowMs + 24n * 3_600_000n;
    expect(async.daysAt(later)).toEqual(sync.daysAt(later));
  });

  it("pauses at least once per channel with a day", async () => {
    let yields = 0;
    const planned = await planAndBuildAsync(snapshot, names, ARGS, () => {
      yields += 1;
      return Promise.resolve();
    });
    expect(planned.days.length).toBeGreaterThan(5);
    expect(yields).toBeGreaterThanOrEqual(planned.days.length);
  });
});

describe("yieldNow", () => {
  it("resolves with setImmediate, and with setTimeout(0) where there is none", async () => {
    await expect(yieldNow()).resolves.toBeUndefined();
    const real = globalThis.setImmediate;
    (globalThis as { setImmediate?: unknown }).setImmediate = undefined;
    try {
      await expect(yieldNow()).resolves.toBeUndefined();
    } finally {
      globalThis.setImmediate = real;
    }
  });
});
