// splitmix64 on two unsigned 32-bit halves, with no bigint. Every function returns
// [hi, lo] as unsigned 32-bit numbers.
type Pair = [number, number];

const TWO_32 = 4294967296;

function add64(aHi: number, aLo: number, bHi: number, bLo: number): Pair {
  const lo = aLo + bLo;
  const carry = lo >= TWO_32 ? 1 : 0;
  return [(aHi + bHi + carry) >>> 0, lo >>> 0];
}

// Low 64 bits of (aHi:aLo) * (bHi:bLo).
function mul64(aHi: number, aLo: number, bHi: number, bLo: number): Pair {
  const a0 = aLo & 0xffff;
  const a1 = aLo >>> 16;
  const b0 = bLo & 0xffff;
  const b1 = bLo >>> 16;
  const p00 = a0 * b0;
  const mid = a0 * b1 + a1 * b0; // below 2^33, exact as a double
  const p11 = a1 * b1;
  const low = p00 + (mid % 65536) * 65536; // below 2^33
  const carry = low >= TWO_32 ? 1 : 0;
  const hiPart = p11 + Math.floor(mid / 65536) + carry;
  const hi = (hiPart + Math.imul(aHi, bLo) + Math.imul(aLo, bHi)) >>> 0;
  return [hi, low >>> 0];
}

function xorShr(hi: number, lo: number, shift: number): Pair {
  // z ^ (z >> shift), logical shift, shift in 1..63
  if (shift >= 32) {
    return [hi, (lo ^ (hi >>> (shift - 32))) >>> 0];
  }
  const sHi = hi >>> shift;
  const sLo = ((hi << (32 - shift)) | (lo >>> shift)) >>> 0;
  return [(hi ^ sHi) >>> 0, (lo ^ sLo) >>> 0];
}

export function splitmix64Halves(hi: number, lo: number): Pair {
  let [zHi, zLo] = add64(hi, lo, 0x9e3779b9, 0x7f4a7c15);
  [zHi, zLo] = xorShr(zHi, zLo, 30);
  [zHi, zLo] = mul64(zHi, zLo, 0xbf58476d, 0x1ce4e5b9);
  [zHi, zLo] = xorShr(zHi, zLo, 27);
  [zHi, zLo] = mul64(zHi, zLo, 0x94d049bb, 0x133111eb);
  return xorShr(zHi, zLo, 31);
}
