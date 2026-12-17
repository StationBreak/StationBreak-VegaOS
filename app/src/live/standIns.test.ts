import {
  canonicalId,
  type CanonicalId,
} from "@stationbreak/core/src/model/types";
import {
  testItem,
  testSettings,
} from "@stationbreak/core/src/testing/schedulerSupport";
import type { ProgramInfo } from "../guide/guideModel";
import { standIns } from "./standIns";

// Ported from the Fire's BuiltInScheduleSourceStandInTest (v1.0.0), for the parts that do not read a Room library.
const hour = 3_600_000;
const id = (n: number): CanonicalId =>
  canonicalId(n.toString(16).padStart(32, "0"));
const settings = testSettings({ seed: 7n });
const items = Array.from({ length: 7 }, (_, i) =>
  testItem(id(100 + i), { runtimeMs: BigInt(2 * hour) }),
);
const day = (pool = items) =>
  ({ settings, n: 20_000n, day: { pool } }) as unknown as Parameters<
    typeof standIns
  >[0];
const info = (itemId: string): ProgramInfo => ({
  title: `Test Movie ${itemId.slice(-3)}`,
  seriesName: null,
  kind: "Movie",
  seasonNumber: null,
  episodeNumber: null,
  productionYear: null,
  runtimeMs: 2 * hour,
});
const block = {
  startMs: 1_760_000_000_000,
  endMs: 1_760_000_000_000 + 5 * hour,
};
const dead = id(100);

describe("standIns", () => {
  it("covers the block from its start, the last clipped, contiguous, no item twice, never the dead one", () => {
    const out = standIns(day(), block, new Set([dead]), info);
    expect(out).toHaveLength(3);
    expect(out[0].startMs).toBe(block.startMs);
    expect(out[out.length - 1].endMs).toBe(block.endMs);
    out.slice(1).forEach((p, i) => expect(p.startMs).toBe(out[i].endMs));
    out.forEach((p) => {
      expect(p.forBlockStartMs).toBe(block.startMs);
      expect(p.itemId).not.toBe(dead);
    });
    expect(new Set(out.map((p) => p.itemId)).size).toBe(out.length);
  });

  it("is the same twice", () => {
    expect(standIns(day(), block, new Set([dead]), info)).toEqual(
      standIns(day(), block, new Set([dead]), info),
    );
  });

  it("is empty for an empty pick", () => {
    expect(
      standIns(day(), block, new Set(items.map((i) => i.id)), info),
    ).toEqual([]);
  });

  it("never lays an item the describer does not name, and names only the picked", () => {
    const asked: string[] = [];
    const gone = new Set<string>(items.slice(1, 6).map((i) => i.id));
    const out = standIns(day(), block, new Set([dead]), (x) => {
      asked.push(x);
      return gone.has(x) ? null : info(x);
    });
    expect(out.every((p) => !gone.has(p.itemId))).toBe(true);
    expect(asked.length).toBeLessThan(items.length);
  });

  it("with a growing exclude keeps the block start and drops the failed item", () => {
    const first = standIns(day(), block, new Set([dead]), info);
    const failed = first[0].itemId as CanonicalId;
    const second = standIns(day(), block, new Set([dead, failed]), info);
    expect(second[0].startMs).toBe(block.startMs);
    expect(second.every((p) => p.itemId !== failed && p.itemId !== dead)).toBe(
      true,
    );
  });
});
