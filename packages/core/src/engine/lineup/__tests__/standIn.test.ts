// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId, ScheduleItem } from "../../../model/types";
import { canonicalId } from "../../../model/types";
import { testItem, testSettings } from "../../../testing/schedulerSupport";
import { pickStandIns } from "../standIn";

// Ported from the reference's StandInTest.kt (core/domain, at the REFERENCE_COMMIT pin).
const settings = testSettings({ seed: 42n });
const hour = 3_600_000n;
const blockStart = 1_760_000_000_000n;
const id = (n: number): CanonicalId =>
  canonicalId(n.toString(16).padStart(32, "0"));
const item = (n: number, runtimeMs: bigint): ScheduleItem =>
  testItem(id(n), { runtimeMs });
const pool = Array.from({ length: 12 }, (_, i) => item(i + 1, hour));

function pick(
  o: {
    from?: readonly ScheduleItem[];
    start?: bigint;
    length?: bigint;
    exclude?: ReadonlySet<CanonicalId>;
    n?: bigint;
  } = {},
): CanonicalId[] {
  return pickStandIns(
    settings,
    o.n ?? 20_000n,
    o.from ?? pool,
    o.start ?? blockStart,
    o.length ?? 3n * hour,
    o.exclude ?? new Set(),
  ).map((i) => i.id);
}

describe("pickStandIns (Fire StandInTest)", () => {
  it("is the same for the same inputs, whatever the pool order", () => {
    expect(pick()).toEqual(pick());
    expect(pick({ from: [...pool].reverse() })).toEqual(pick());
  });

  it("differs for another block start or day", () => {
    const starts = Array.from({ length: 5 }, (_, i) =>
      pick({ start: blockStart + BigInt(i) * 1_800_000n }).join(),
    );
    expect(new Set(starts).size).toBeGreaterThan(1);
    expect(pick({ n: 20_001n })).not.toEqual(pick());
  });

  it("never returns an excluded id", () => {
    const first = pick({ length: 12n * hour });
    const banned = new Set(first.slice(0, 4));
    const again = pick({ length: 12n * hour, exclude: banned });
    expect(again.some((i) => banned.has(i))).toBe(false);
    expect(again).toHaveLength(8);
  });

  it("chains until the length is covered", () => {
    const run = (length: bigint) =>
      pickStandIns(settings, 1n, pool, blockStart, length, new Set());
    expect(run(2n * hour + 1n)).toHaveLength(3);
    expect(run(2n * hour)).toHaveLength(2);
  });

  it("skips unairable runtimes", () => {
    const mixed = [item(1, 59_999n), item(2, 25n * hour), item(3, hour)];
    expect(pick({ from: mixed, length: hour })).toEqual([id(3)]);
  });

  it("is empty for a pool holding only the excluded item, or no pool", () => {
    expect(pick({ from: [item(1, hour)], exclude: new Set([id(1)]) })).toEqual(
      [],
    );
    expect(pick({ from: [] })).toEqual([]);
  });

  it("returns what the pool has when it runs out", () => {
    expect(pick({ length: 100n * hour })).toHaveLength(12);
  });

  it("matches Fire's golden order (seed 42, n 20000, ids 1..5)", () => {
    const five = [1, 2, 3, 4, 5].map((n) => item(n, hour));
    const order = pickStandIns(
      settings,
      20_000n,
      five,
      blockStart,
      5n * hour,
      new Set(),
    ).map((i) => i.id);
    expect(order).toEqual([5, 2, 3, 1, 4].map(id));
  });
});
