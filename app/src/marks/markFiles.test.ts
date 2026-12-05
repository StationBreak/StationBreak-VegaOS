import {
  MARK_BOX_DP,
  MARK_BUCKETS,
  markBucketOf,
  markKeyOf,
  markVariantOf,
  pickMarkBucket,
  variantForTint,
} from "./markFiles";

// Ported from the reference's core/ui MarkBucketTest.kt and MarkFileNameTest.kt, same inputs and expected values.

describe("pickMarkBucket", () => {
  const all = new Set([32, 48, 64]);

  it("chooses the smallest bucket that covers the box", () => {
    // The 50 dp box needs 50 px at 1x (a 32 dp, 64 px file does), 75 at 1.5x (48 dp, 96 px), 100 at 2x (64 dp).
    expect(pickMarkBucket(all, MARK_BOX_DP, 1)).toBe(32);
    expect(pickMarkBucket(all, MARK_BOX_DP, 1.5)).toBe(48);
    expect(pickMarkBucket(all, MARK_BOX_DP, 2)).toBe(64);
    expect(pickMarkBucket(all, MARK_BOX_DP, 3)).toBe(64);
  });

  it("uses a key's one size at any density", () => {
    for (const density of [1, 1.5, 2, 3]) {
      expect(pickMarkBucket(new Set([32]), MARK_BOX_DP, density)).toBe(32);
      expect(pickMarkBucket(new Set([64]), MARK_BOX_DP, density)).toBe(64);
    }
  });

  it("falls back to the next larger bucket, then the largest", () => {
    expect(pickMarkBucket(new Set([32, 64]), MARK_BOX_DP, 1.5)).toBe(64);
    expect(pickMarkBucket(new Set([32, 48]), MARK_BOX_DP, 2)).toBe(48);
  });

  it("gives no bucket when there are none", () => {
    expect(pickMarkBucket(new Set(), MARK_BOX_DP, 2)).toBeNull();
  });

  it("follows the density for the generated 48 and 64 dp sets", () => {
    const generated = new Set([48, 64]);
    expect(pickMarkBucket(generated, MARK_BOX_DP, 1)).toBe(48);
    expect(pickMarkBucket(generated, MARK_BOX_DP, 1.5)).toBe(48);
    expect(pickMarkBucket(generated, MARK_BOX_DP, 1.9)).toBe(48);
    expect(pickMarkBucket(generated, MARK_BOX_DP, 2)).toBe(64);
    expect(pickMarkBucket(generated, MARK_BOX_DP, 3)).toBe(64);
  });
});

describe("mark file names", () => {
  it("takes the key from a 32 dp name", () => {
    expect(markKeyOf("sl_004_little-farm_32dp.png")).toBe("little-farm");
  });

  it("accepts the 32, 48 and 64 dp buckets", () => {
    for (const n of MARK_BUCKETS) {
      expect(markKeyOf(`sl_004_little-farm_${n}dp.png`)).toBe("little-farm");
      expect(markBucketOf(`sl_004_little-farm_${n}dp.png`)).toBe(n);
    }
    expect(markBucketOf("sl_004_little-farm_40dp.png")).toBeNull();
  });

  it("gives no key for any other name", () => {
    expect(markKeyOf("sl_004_little-farm_40dp.png")).toBeNull();
    expect(markKeyOf("sl_004_little-farm_128dp.png")).toBeNull();
    expect(markKeyOf("readme.md")).toBeNull();
    expect(markKeyOf("")).toBeNull();
    expect(markKeyOf("sl_4_x_32dp.png")).toBeNull();
  });

  it("gives no key for path characters or upper case", () => {
    expect(markKeyOf("sl_004_../x_32dp.png")).toBeNull();
    expect(markKeyOf("sl_004_a/b_32dp.png")).toBeNull();
    expect(markKeyOf("../sl_004_x_32dp.png")).toBeNull();
    expect(markKeyOf("sl_004_Little_32dp.png")).toBeNull();
    expect(markKeyOf("sl_004_x_32dp.png.bak")).toBeNull();
    expect(markKeyOf("sl_004_x_32dp.png\nextra")).toBeNull();
  });

  it("gives a mono name the same key and bucket as its colour one", () => {
    expect(markKeyOf("sl_004_little-farm_mono_48dp.png")).toBe("little-farm");
    expect(markBucketOf("sl_004_little-farm_mono_48dp.png")).toBe(48);
    expect(markVariantOf("sl_004_little-farm_mono_64dp.png")).toBe("mono");
    expect(markVariantOf("sl_004_little-farm_64dp.png")).toBe("colour");
  });

  it("does not take any other suffix as a variant", () => {
    expect(markVariantOf("sl_004_little-farm_color_48dp.png")).toBeNull();
    expect(markVariantOf("sl_004_little-farm_mono_40dp.png")).toBeNull();
    expect(markVariantOf("sl_004_little-farm_mono_mono_48dp.png")).toBeNull();
    expect(markKeyOf("sl_004_little-farm_mono__48dp.png")).toBeNull();
  });
});

describe("variantForTint", () => {
  it("draws the colour render with no tint (Dark) and the mono one with a tint (Light)", () => {
    expect(variantForTint(null)).toBe("colour");
    expect(variantForTint("#1C1B19")).toBe("mono");
  });
});
