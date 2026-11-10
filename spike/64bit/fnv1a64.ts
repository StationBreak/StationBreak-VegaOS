const FNV_OFFSET_BASIS = 0xCBF29CE484222325n;
const FNV_PRIME = 0x100000001B3n;

export function fnv1a64(bytes: Uint8Array): bigint {
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < bytes.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(bytes[i])) * FNV_PRIME);
  }
  return hash;
}
