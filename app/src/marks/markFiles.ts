// Channel mark file names and sizes. Ported from the reference's core/ui/.../mark/AssetMarkLoader.kt (`markKeyOf`,
// `markVariantOf`, `markBucketOf`, `pickMarkBucket`) and MarkVisual.kt (`variantForTint`). Pure functions: the loader that
// reads the files and the component that draws them come later (#379).

/**
 * The sizes a bundled mark may come in. A name is `_<N>dp`: N dp at 2x, so `_48dp` is 96 px wide and `_64dp` is 128 px
 * wide (the reference's generator makes those two; 32 is still accepted).
 */
export const MARK_BUCKETS: readonly number[] = [32, 48, 64];

/** The two renders of a mark: its own colours, or all fills white (the Light theme tints it with ink). */
export type MarkVariant = "colour" | "mono";

const MARK_FILE = /^sl_(\d{3})_([a-z0-9-]+)(_mono)?_(32|48|64)dp\.png$/;

/** A bucket is N dp at 2x. */
const BUCKET_SCALE = 2;

/** The width of the box a mark is drawn in, in dp: what the bucket has to cover. */
export const MARK_BOX_DP = 50;

/**
 * The recipe key in a bundled mark's file name, `sl_<NNN>_<key>_<N>dp.png` or `sl_<NNN>_<key>_mono_<N>dp.png` with N in
 * `MARK_BUCKETS`, or null for any other name. The only way an asset name is ever accepted: nothing else is turned into
 * an asset path.
 */
export function markKeyOf(fileName: string): string | null {
  return MARK_FILE.exec(fileName)?.[2] ?? null;
}

/** Which render a bundled mark's file name is, or null for any other name. */
export function markVariantOf(fileName: string): MarkVariant | null {
  const match = MARK_FILE.exec(fileName);
  if (match === null) return null;
  return match[3] === undefined ? "colour" : "mono";
}

/** The bucket (dp at 2x) in a bundled mark's file name, or null for any other name. */
export function markBucketOf(fileName: string): number | null {
  const match = MARK_FILE.exec(fileName);
  return match === null ? null : Number(match[4]);
}

/**
 * The bucket to decode for a box `boxDp` wide at `density` pixels per dp: the smallest of `available` whose pixels (twice
 * its N) cover the box, else the largest there is, and null when there is none. A key with only one size uses it at any
 * density, so no particular size is required.
 */
export function pickMarkBucket(
  available: ReadonlySet<number>,
  boxDp: number,
  density: number,
): number | null {
  const needed = boxDp * density;
  const sorted = [...available].sort((a, b) => a - b);
  const covering = sorted.find((n) => n * BUCKET_SCALE >= needed);
  return covering ?? sorted[sorted.length - 1] ?? null;
}

/** The render a guide draws: the colour one when it has no mark tint (Dark), the mono one when it does (Light). */
export function variantForTint(tint: string | null): MarkVariant {
  return tint === null ? "colour" : "mono";
}
