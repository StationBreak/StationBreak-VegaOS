const GOLDEN_GAMMA_HI = 0x9E3779B9;
const GOLDEN_GAMMA_LO = 0x7F4A7C15;
const MIX_1_HI = 0xBF58476D;
const MIX_1_LO = 0x1CE4E5B9;
const MIX_2_HI = 0x94D049BB;
const MIX_2_LO = 0x133111EB;

function add64(aHi: number, aLo: number, bHi: number, bLo: number): [number, number] {
  const lo = (aLo + bLo) >>> 0;
  const carry = ((aLo + bLo) > 0xFFFFFFFF) ? 1 : 0;
  const hi = (aHi + bHi + carry) >>> 0;
  return [hi, lo];
}

function mul64(aHi: number, aLo: number, bHi: number, bLo: number): [number, number] {
  const aL = aLo & 0xFFFF;
  const aH = aLo >>> 16;
  const bL = bLo & 0xFFFF;
  const bH = bLo >>> 16;
  
  const ll = Math.imul(aL, bL);
  const hl = Math.imul(aH, bL);
  const lh = Math.imul(aL, bH);
  const hh = Math.imul(aH, bH);
  
  const mid = (ll >>> 16) + (hl & 0xFFFF) + lh;
  const hiResult = (hl >>> 16) + (mid >>> 16) + hh + Math.imul(aHi, bLo) + Math.imul(aLo, bHi);
  
  return [hiResult >>> 0, ((mid & 0xFFFF) << 16) + (ll & 0xFFFF) >>> 0];
}

function xor64(aHi: number, aLo: number, bHi: number, bLo: number): [number, number] {
  return [aHi ^ bHi, aLo ^ bLo];
}

function shr64(hi: number, lo: number, shift: number): [number, number] {
  if (shift >= 32) {
    return [0, hi >>> (shift - 32)];
  }
  return [hi >>> shift, ((hi << (32 - shift)) | (lo >>> shift)) >>> 0];
}

export function splitmix64Halves(hi: number, lo: number): [number, number] {
  // Add golden gamma
  let [zHi, zLo] = add64(hi, lo, GOLDEN_GAMMA_HI, GOLDEN_GAMMA_LO);
  
  // First mix: (z ^ (z >> SHIFT_1)) * MIX_1
  const [shiftedHi, shiftedLo] = shr64(zHi, zLo, 30);
  [zHi, zLo] = xor64(zHi, zLo, shiftedHi, shiftedLo);
  [zHi, zLo] = mul64(zHi, zLo, MIX_1_HI, MIX_1_LO);
  
  // Second mix: (z ^ (z >> SHIFT_2)) * MIX_2
  const [shifted2Hi, shifted2Lo] = shr64(zHi, zLo, 27);
  [zHi, zLo] = xor64(zHi, zLo, shifted2Hi, shifted2Lo);
  [zHi, zLo] = mul64(zHi, zLo, MIX_2_HI, MIX_2_LO);
  
  // Final xor: z ^ (z >> SHIFT_3)
  const [shifted3Hi, shifted3Lo] = shr64(zHi, zLo, 31);
  [zHi, zLo] = xor64(zHi, zLo, shifted3Hi, shifted3Lo);
  
  return [zHi, zLo];
}
