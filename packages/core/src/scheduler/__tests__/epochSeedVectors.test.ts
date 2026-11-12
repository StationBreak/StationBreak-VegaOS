// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { splitmix64 } from "../../primitives/splitmix64";
import { GAMMA } from "../../primitives/seeds";
import { loadVectorFile } from "../../testing/vectors";
import { seedN } from "../epochs";

// Ported from EpochSeedVectorsTest.kt. `seed_n = splitmix64(seed + n * 0x9E3779B97F4A7C15)` against
// `docs/rules-format/vectors/epoch-seed.json`, which an independent reference computed from the format text.

interface U64 {
  dec: string;
}
interface Row {
  seed: U64;
  n: string;
  nUnsigned: U64;
  state: U64;
  seed_n: U64;
}

const rows = loadVectorFile<{ vectors: Row[] }>("epoch-seed.json").vectors;
const u64 = (v: U64): bigint => BigInt(v.dec);

describe("EpochSeedVectors", () => {
  it("everyVectorMatches", () => {
    expect(rows.length).toBeGreaterThanOrEqual(20);
    for (const row of rows) {
      const seed = u64(row.seed);
      const n = BigInt(row.n);
      expect([`seed=${seed} n=${n}`, seedN(seed, n)]).toEqual([
        `seed=${seed} n=${n}`,
        u64(row.seed_n),
      ]);
    }
  });

  it("theIntermediateStateAndTheUnsignedFormOfNAgree", () => {
    for (const row of rows) {
      const seed = u64(row.seed);
      const n = BigInt(row.n);
      const nUnsigned = BigInt.asUintN(64, n);
      expect(nUnsigned).toBe(u64(row.nUnsigned));
      expect(BigInt.asUintN(64, seed + nUnsigned * GAMMA)).toBe(u64(row.state));
      expect(splitmix64(u64(row.state))).toBe(u64(row.seed_n));
    }
  });

  it("theFileCoversNegativeAndLargeEpochNumbers", () => {
    const ns = rows.map((it) => BigInt(it.n));
    expect(ns.some((it) => it < 0n)).toBe(true);
    expect(ns.includes(0n) && ns.includes(1n) && ns.includes(-1n)).toBe(true);
    expect(
      ns.some((it) => it > 2_147_483_647n) &&
        ns.some((it) => it < -2_147_483_648n),
    ).toBe(true);
    const seeds = rows.map((it) => u64(it.seed));
    expect(seeds.some((it) => it >= 1n << 63n)).toBe(true);
  });

  it("epochZeroIsTheChannelSeedMixedOnce", () => {
    expect(seedN(7n, 0n)).toBe(splitmix64(7n));
  });

  it("aNegativeNWrapsAsItsTwosComplement", () => {
    // seed + (-1) * gamma == seed - gamma (mod 2^64)
    expect(seedN(100n, -1n)).toBe(splitmix64(BigInt.asUintN(64, 100n - GAMMA)));
  });
});
