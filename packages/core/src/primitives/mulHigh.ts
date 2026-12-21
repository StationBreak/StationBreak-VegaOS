// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The high 64 bits of the exact 128-bit product of two unsigned 64-bit numbers: `floor(a * b / 2^64)`
 * (docs/rules-format.md, "Primitives", `mulHigh`; the Kotlin `MulHigh.kt`). `mulHigh(key, n)` is always below `n`.
 */
export function mulHigh(a: bigint, b: bigint): bigint {
  return (BigInt.asUintN(64, a) * BigInt.asUintN(64, b)) >> 64n;
}
