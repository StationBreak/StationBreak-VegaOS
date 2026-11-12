// A port of Kotlin's `kotlin.random.Random(seed: Int)` (the XorWow generator) and of `shuffled(random)`, so the seeded
// property tests of the reference draw the same worlds here. Test support only.

const INT_MIN = -0x8000_0000;

/** The seeded generator `Random(seed)`: 32-bit integer arithmetic throughout, as Kotlin's `Int`. */
export class KotlinRandom {
  private x: number;

  private y: number;

  private z = 0;

  private w = 0;

  private v: number;

  private addend: number;

  constructor(seed: number) {
    const seed1 = seed | 0;
    const seed2 = seed1 >> 31;
    this.x = seed1;
    this.y = seed2;
    this.v = ~seed1;
    this.addend = ((seed1 << 10) ^ (seed2 >>> 4)) | 0;
    // Some trivial seeds give several values with zeroes in the upper bits, so the first 64 are discarded.
    for (let i = 0; i < 64; i++) this.nextInt();
  }

  /** The next 32-bit integer (`nextInt()`). */
  nextInt(): number;

  /** An integer in `[0, until)` (`nextInt(until)`). */
  nextInt(until: number): number;

  /** An integer in `[from, until)` (`nextInt(from, until)`). */
  nextInt(from: number, until: number): number;

  nextInt(a?: number, b?: number): number {
    if (a === undefined) return this.next32();
    const from = b === undefined ? 0 : a;
    const until = b === undefined ? a : b;
    if (until <= from) {
      throw new RangeError("Random range is empty");
    }
    const n = (until - from) | 0;
    if (n > 0 || n === INT_MIN) {
      let rnd: number;
      if ((n & -n) === n) {
        rnd = this.nextBits(31 - Math.clz32(n));
      } else {
        let v: number;
        let bits: number;
        do {
          bits = this.next32() >>> 1;
          v = bits % n;
        } while (((bits - v + (n - 1)) | 0) < 0);
        rnd = v;
      }
      return (from + rnd) | 0;
    }
    // A range wider than an Int: draw until it falls inside, as the Kotlin does.
    let rnd: number;
    do {
      rnd = this.next32();
    } while (rnd < from || rnd >= until);
    return rnd;
  }

  /** `true` or `false` from one bit (`nextBoolean()`). */
  nextBoolean(): boolean {
    return this.nextBits(1) !== 0;
  }

  private nextBits(bitCount: number): number {
    return (this.next32() >>> (32 - bitCount)) & (-bitCount >> 31);
  }

  private next32(): number {
    let t = this.x;
    t ^= t >>> 2;
    this.x = this.y;
    this.y = this.z;
    this.z = this.w;
    const v0 = this.v;
    this.w = v0;
    t = (t ^ (t << 1) ^ v0 ^ (v0 << 4)) | 0;
    this.v = t;
    this.addend = (this.addend + 362437) | 0;
    return (t + this.addend) | 0;
  }
}

/** `list.shuffled(random)`: Kotlin's Fisher-Yates from the last index down, drawing `nextInt(i + 1)`. */
export function shuffled<T>(list: readonly T[], random: KotlinRandom): T[] {
  const out = [...list];
  for (let i = out.length - 1; i >= 1; i--) {
    const j = random.nextInt(i + 1);
    const copy = out[i];
    out[i] = out[j];
    out[j] = copy;
  }
  return out;
}
