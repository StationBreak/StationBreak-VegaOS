// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { splitmix64 } from "../primitives/splitmix64";

// A port of SeededGen.kt (a test file in the reference), the generator its property tests draw cases from. Test
// support only.

const GAMMA = 0x9e3779b97f4a7c15n;
const HEX_RADIX = 16;
const HEX_DIGITS_64 = 16;
const PERCENT = 100;

/**
 * A deterministic generator for property tests, built on `splitmix64` so it needs no library and gives the same cases
 * on every platform. Rerun a failing case with `new SeededGen(<seed from the failure message>)`.
 */
export class SeededGen {
  readonly seed: bigint;

  private state: bigint;

  constructor(seed: bigint) {
    this.seed = BigInt.asUintN(64, seed);
    this.state = this.seed;
  }

  nextULong(): bigint {
    const out = splitmix64(this.state);
    this.state = BigInt.asUintN(64, this.state + GAMMA);
    return out;
  }

  /** A number in `0 until bound`. The tiny modulo bias does not matter for test data. */
  nextInt(bound: number): number {
    if (!(bound > 0)) throw new RangeError("bound must be positive");
    return Number(this.nextULong() % BigInt(bound));
  }

  /** A number from `first` to `last`, both included (the Kotlin `nextInt(first..last)`). */
  nextIntIn(first: number, last: number): number {
    return first + this.nextInt(last - first + 1);
  }

  /** True with a chance of `percent` in 100. */
  chance(percent: number): boolean {
    return this.nextInt(PERCENT) < percent;
  }

  pick<T>(options: readonly T[]): T {
    return options[this.nextInt(options.length)] as T;
  }

  /** 32 lower-case hex digits: a canonical ID. */
  hexId(): string {
    return this.hex64() + this.hex64();
  }

  private hex64(): string {
    return this.nextULong().toString(HEX_RADIX).padStart(HEX_DIGITS_64, "0");
  }
}

/**
 * Runs `check` on `cases` generated cases. Each case gets its own `SeededGen`, whose seed comes from `baseSeed` and the
 * case number. A failure rethrows with the case and the seed, so the case can be rerun alone.
 */
export function forAllCases(
  name: string,
  baseSeed: bigint,
  cases: number,
  check: (gen: SeededGen) => void,
): void {
  for (let index = 0; index < cases; index++) {
    const seed = splitmix64(BigInt.asUintN(64, baseSeed + BigInt(index)));
    try {
      check(new SeededGen(seed));
    } catch (failure) {
      const reason =
        failure instanceof Error ? failure.message : String(failure);
      const message = `${name}: case ${index} failed, seed ${seed} (new SeededGen(${seed}n)): ${reason}`;
      throw new Error(message, { cause: failure });
    }
  }
}
