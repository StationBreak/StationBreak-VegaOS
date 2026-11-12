// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  keyOrderItemOf,
  failuresOf,
  str,
  obj,
  type J,
} from "../../testing/dayCases";
import { canonicalId } from "../../model/types";
import {
  noFilms,
  noKeeps,
  noWeights,
  testSettings,
} from "../../testing/schedulerSupport";
import { loadVectorFile } from "../../testing/vectors";
import { buildDay } from "../day";
import { seedN as epochSeedN } from "../epochs";
import { chronological, groupKey } from "../orderings";

// The tests of the reference's KeyOrderVectorsTest, LineupVectorsTest and LineupV3VectorsTest that the consolidated
// `keyOrderVectors.test.ts` and `lineupVectors.test.ts` do not make on their own: the worked examples, the epoch seed of
// a vector, the out-of-day query, and what the whole-day files must cover. The agreement and tiling tests are in the
// consolidated files.

/** A 64-bit vector value is an object with a `dec` string. */
const u64 = (v: unknown): bigint => BigInt(str((v as J).dec));

const keyOrder = loadVectorFile<{ vectors: J[] }>("key-order.json").vectors;
const v3 = loadVectorFile<{ cases: J[] }>("lineup-v3.json").cases;
const v3Days = v3.filter((it) => it.inputError === undefined);
const v3Errors = v3.filter((it) => it.inputError !== undefined);

function named(part: string): J[] {
  return v3Days.filter((it) => str(it.name).includes(part));
}

describe("KeyOrderVectors", () => {
  it("theWorkedExampleOfTheFormatDocIsThere", () => {
    const found = keyOrder.find((it) =>
      str(it.name).startsWith("chronological, the format doc's worked example"),
    );
    expect(found).toBeDefined();
    const c = found as J;
    const order = chronological((c.items as J[]).map(keyOrderItemOf)).map(
      (it) => it.id as string,
    );
    // special, then the three 2020-01-01 items by group ID (1, 2, movie 4), then 01-02, 01-08, undated last.
    expect(order.map((it) => it.charAt(0))).toEqual([
      "e",
      "a",
      "c",
      "4",
      "d",
      "b",
      "f",
    ]);
  });

  it("theGroupKeyUsesTheChannelSeedAndTheGroupId", () => {
    const found = keyOrder.find((it) =>
      str(it.name).startsWith("randomInOrder, the format doc's worked example"),
    );
    expect(found).toBeDefined();
    const c = found as J;
    const seed = u64(c.seed);
    for (const group of c.groups as J[]) {
      expect(groupKey(seed, canonicalId(str(group.groupId)))).toBe(
        u64(group.key),
      );
    }
  });

  it("theShuffleSeedNComesFromTheChannelSeedAndN", () => {
    const found = keyOrder.find((it) => it.n !== undefined);
    expect(found).toBeDefined();
    const c = found as J;
    expect(epochSeedN(u64(c.seed), BigInt(str(c.n)))).toBe(u64(c.seedN));
  });
});

describe("LineupVectors", () => {
  it("aTimeOutsideTheDayThrows", () => {
    const day = buildDay(
      testSettings(),
      [],
      0n,
      noFilms(),
      noWeights(),
      noKeeps(),
    );
    expect(() => day.whatsOn(day.endMs, 0)).toThrow(RangeError);
  });
});

describe("LineupV3Vectors", () => {
  it("theFileHasAtLeastTwentyFourCases", () => {
    expect(v3Days.length).toBeGreaterThanOrEqual(24);
    expect(new Set(v3.map((it) => str(it.name))).size).toBe(v3.length);
    expect(v3Errors.length).toBeGreaterThanOrEqual(6);
  });

  it("theFileCoversWhatThePlanAsks", () => {
    const grid = (aligned: boolean) =>
      v3Days.filter(
        (it) =>
          String(obj(obj(it, "settings"), "timing").alignToGrid) ===
          String(aligned),
      ).length;
    // Both grid modes.
    expect(grid(true) > 0 && grid(false) > 0).toBe(true);
    // The planned end, a short pool, per-kind window edges and trim-window days.
    expect(named("planned end").length).toBeGreaterThan(0);
    expect(named("short pool").length).toBeGreaterThan(0);
    expect(named("runtime windows per kind").length).toBeGreaterThanOrEqual(3);
    expect(named("trim window").length).toBeGreaterThanOrEqual(4);
  });

  it("everyInputErrorCaseIsRejected", () => {
    for (const c of v3Errors) {
      expect(failuresOf(c)).toEqual([]);
    }
  });
});
