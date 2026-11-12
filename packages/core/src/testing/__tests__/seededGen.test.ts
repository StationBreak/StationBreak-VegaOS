// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { splitmix64 } from "../../primitives/splitmix64";
import { forAllCases, SeededGen } from "../seededGen";

const GAMMA = 0x9e3779b97f4a7c15n;

describe("SeededGen", () => {
  it("drawsTheSplitmixSequenceFromItsSeed", () => {
    const gen = new SeededGen(42n);
    expect(gen.nextULong()).toBe(splitmix64(42n));
    expect(gen.nextULong()).toBe(splitmix64(42n + GAMMA));
  });

  it("givesTheSameCasesForTheSameSeed", () => {
    const a = new SeededGen(7n);
    const b = new SeededGen(7n);
    for (let i = 0; i < 20; i++) expect(a.nextInt(1000)).toBe(b.nextInt(1000));
  });

  it("keepsNumbersInRange", () => {
    const gen = new SeededGen(1n);
    for (let i = 0; i < 500; i++) {
      const n = gen.nextInt(7);
      expect(n >= 0 && n < 7).toBe(true);
      const m = gen.nextIntIn(-48, 56);
      expect(m >= -48 && m <= 56).toBe(true);
    }
    expect(() => gen.nextInt(0)).toThrow(
      new RangeError("bound must be positive"),
    );
  });

  it("hasChancesAtTheEnds", () => {
    const gen = new SeededGen(3n);
    for (let i = 0; i < 100; i++) {
      expect(gen.chance(0)).toBe(false);
      expect(gen.chance(100)).toBe(true);
    }
  });

  it("makesCanonicalHexIds", () => {
    expect(new SeededGen(5n).hexId()).toMatch(/^[0-9a-f]{32}$/);
  });

  it("namesTheCaseAndSeedOfAFailure", () => {
    let seen: bigint | null = null;
    expect(() =>
      forAllCases("demo", 9n, 5, (gen) => {
        seen = gen.seed;
        throw new Error("boom");
      }),
    ).toThrow(
      `demo: case 0 failed, seed ${splitmix64(9n)} (new SeededGen(${splitmix64(9n)}n)): boom`,
    );
    expect(seen).toBe(splitmix64(9n));
  });
});
