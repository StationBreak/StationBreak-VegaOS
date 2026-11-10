const GOLDEN_GAMMA = 0x9E3779B97F4A7C15n;
const MIX_1 = 0xBF58476D1CE4E5B9n;
const MIX_2 = 0x94D049BB133111EBn;
const SHIFT_1 = 30;
const SHIFT_2 = 27;
const SHIFT_3 = 31;

export function splitmix64(x: bigint): bigint {
  let z = BigInt.asUintN(64, x + GOLDEN_GAMMA);
  z = BigInt.asUintN(64, (z ^ (z >> BigInt(SHIFT_1))) * MIX_1);
  z = BigInt.asUintN(64, (z ^ (z >> BigInt(SHIFT_2))) * MIX_2);
  return BigInt.asUintN(64, z ^ (z >> BigInt(SHIFT_3)));
}
