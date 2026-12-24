import {
  CollectionNames,
  canonicalId,
  type RuleSeries,
  type RuleSnapshot,
} from "@stationbreak/core/src/model/types";
import { snapshotOf } from "../runEngine";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import { evaluatePool } from "@stationbreak/core/src/engine/poolEvaluator";
import { POOL_KIDS_ONLY } from "@stationbreak/core/src/engine/poolPolicy";
import {
  Src,
  episode,
  idOf,
  rules,
  series,
} from "@stationbreak/core/src/testing/snapshots";
import { currentDays, nextBoundary } from "./liveDays";
import { planAndBuild } from "./plan";

// #218: a series whose providerIds is not a Map is a broken snapshot. The kid-bump list throws on it, and the real pool
// evaluator and the real day build (not a stand-in callback) let the throw out: nothing airs from that series, and the live
// screen keeps its old days. Synthetic data only.

const HOUR = 3_600_000;
const NOW = BigInt(Date.UTC(2026, 10, 12, 20, 0, 0));
const SHOW = idOf(0x60);
const KIDS_GENRES = ["Animation", "Family"];
const KID_ITEMS = Array.from({ length: 120 }, (_, i) => idOf(0x1000 + i));

// The synthetic library (so the lineup has channels) plus one kid-rated series of its own.
function kidsSnapshot(): { snap: RuleSnapshot; names: Map<string, string> } {
  const base = snapshotOf(new SyntheticLibrary(400));
  const lib = base.snapshot.items[0].libraryId;
  const kids = KID_ITEMS.map((id) =>
    episode(id, SHOW, { library: lib, rating: "TV-Y7", genres: KIDS_GENRES }),
  );
  const snap: RuleSnapshot = {
    ...base.snapshot,
    items: [...base.snapshot.items, ...kids],
    series: new Map([
      ...base.snapshot.series,
      [SHOW, series(SHOW, { rating: "TV-Y7", genres: KIDS_GENRES })],
    ]),
  };
  return { snap, names: base.names };
}

function breakIt(snap: RuleSnapshot): void {
  const good = snap.series.get(SHOW) as RuleSeries;
  const broken = {
    ...good,
    providerIds: { tvdb: "0000000" },
  } as unknown as RuleSeries;
  (snap.series as Map<typeof SHOW, RuleSeries>).set(SHOW, broken);
}

describe("a series whose provider ids are not a Map", () => {
  it("makes the real pool evaluator throw, and no kid pool item comes out", () => {
    const { snap } = kidsSnapshot();
    const kids = rules([Src.library(snap.items[0].libraryId)], {
      maxRating: "PG",
    });
    expect(
      evaluatePool(kids, snap, POOL_KIDS_ONLY).items.length,
    ).toBeGreaterThan(0);
    // A broken snapshot as a load would hand over, with a series map of its own: one that was evaluated is not changed.
    const bad = { ...snap, series: new Map(snap.series) };
    breakIt(bad);
    expect(() => evaluatePool(kids, bad, POOL_KIDS_ONLY)).toThrow(
      /providerIds must be a Map/,
    );
  });

  it("makes the real day build throw, so the live screen keeps its old days and the next day is empty", async () => {
    const { snap, names } = kidsSnapshot();
    const planned = planAndBuild(snap, names, {
      server: canonicalId("5e".padStart(32, "0")),
      user: canonicalId("5f".padStart(32, "0")),
      nowMs: NOW,
      offsetMinutes: 0,
      collectionNames: new CollectionNames(new Map()),
      clock: () => 0,
    });
    const aired = (days: typeof planned.days): number =>
      days.filter((d) => d.hidden === null).length;
    // The unbroken build airs the series, so the test is not passing for want of content.
    expect(aired(planned.days)).toBeGreaterThan(0);
    expect(() => planned.daysAt(NOW + BigInt(30 * HOUR))).not.toThrow();

    breakIt(snap);
    expect(() => planned.daysAt(NOW + BigInt(30 * HOUR))).toThrow(
      /providerIds must be a Map/,
    );
    expect(
      currentDays(planned.days, planned.daysAt, Number(NOW) + 30 * HOUR),
    ).toBe(planned.days);
    await expect(
      planned.prepareDays(nextBoundary(planned.days) as bigint, {
        pause: () => Promise.resolve(),
      }),
    ).rejects.toThrow(/providerIds must be a Map/);
  });
});
