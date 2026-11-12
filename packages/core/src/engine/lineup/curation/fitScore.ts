// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { wrapLong } from "./curationDefaults";

const FRAC_BITS = 16n;
const MID_BITS = 30;
const SPECIFICITY_SCALE = 100n << 32n;

/**
 * Binary logarithm of `x` (at least 1) in 16-bit fixed point, by integer squaring: the whole part is the highest set
 * bit, then 16 fraction bits. Integer only, so every TV gets the same answer. `x` must be positive (and, as a Kotlin `Long`,
 * below 2^63). Throws `RangeError` when it is not positive.
 */
export function log2Q16(x: bigint): bigint {
  if (!(x > 0n)) throw new RangeError("log2 needs a positive number");
  // 63 - countLeadingZeroBits for a positive Long: the index of the highest set bit.
  const k = x.toString(2).length - 1;
  // m stays below 2^32, so m * m stays below 2^64 and never wraps.
  let m = k <= MID_BITS ? x << BigInt(MID_BITS - k) : x >> BigInt(k - MID_BITS);
  let frac = 0n;
  for (let bit = Number(FRAC_BITS) - 1; bit >= 0; bit--) {
    m = (m * m) >> BigInt(MID_BITS);
    if (m >= 1n << BigInt(MID_BITS + 1)) {
      m >>= 1n;
      frac |= 1n << BigInt(bit);
    }
  }
  return (BigInt(k) << FRAC_BITS) | frac;
}

/**
 * 100 / log2(2 + `candidateTitles`) in 16-bit fixed point (truncating division): a channel with fewer candidates fits
 * each title more. `candidateTitles` must not be negative. Throws `RangeError` otherwise.
 */
export function specificityQ16(candidateTitles: number): bigint {
  if (!(candidateTitles >= 0)) {
    throw new RangeError("A channel has no negative candidates");
  }
  return SPECIFICITY_SCALE / log2Q16(2n + BigInt(candidateTitles));
}

/** What one title brings to one channel's fit score. The Kotlin `FitInputs`; build one with `fitInputs`. */
export interface FitInputs {
  readonly genreHits: number;
  readonly tagHits: number;
  readonly themeStudio: boolean;
  readonly guestOnly: boolean;
  readonly anchor: boolean;
  readonly kidOnKid: boolean;
  readonly formatFits: boolean;
  readonly toneMs: bigint;
  readonly candidateMs: bigint;
}

/** The `FitInputs` of `input`: a plain carrier, with no checks. */
export function fitInputs(input: FitInputs): FitInputs {
  return { ...input };
}

const GENRE_POINTS = 40n;
const TAG_POINTS = 35n;
const TAG_HITS_MAX = 2;
const STUDIO_POINTS = 120n;
const GUEST_ONLY_POINTS = 150n;
const ANCHOR_POINTS = 1000n;
const KID_POINTS = 200n;
const FORMAT_POINTS = 80n;
const TONE_POINTS = 60n;

/** The fit of a title to a channel with `candidateTitles` (not negative) candidates, in 16-bit fixed point. */
export function fitScoreQ16(candidateTitles: number, f: FitInputs): bigint {
  return wrapLong(
    specificityQ16(candidateTitles) +
      fitPointsQ16(
        f.genreHits,
        f.tagHits,
        f.themeStudio,
        f.guestOnly,
        f.anchor,
        f.kidOnKid,
        f.formatFits,
        f.toneMs,
        f.candidateMs,
      ),
  );
}

/**
 * The fit score without its specificity term, in 16-bit fixed point: the one place the points are written. A caller
 * that scores many titles on one channel adds the channel's `specificityQ16` once and allocates no `FitInputs`.
 * The tone term is `60 * toneMs / candidateMs` with truncating division, left to right as in the Kotlin.
 */
export function fitPointsQ16(
  genreHits: number,
  tagHits: number,
  themeStudio: boolean,
  guestOnly: boolean,
  anchor: boolean,
  kidOnKid: boolean,
  formatFits: boolean,
  toneMs: bigint,
  candidateMs: bigint,
): bigint {
  // Kotlin evaluates the sum left to right, each Long operation wrapping; wrapping every step matches it.
  let plain = wrapLong(GENRE_POINTS * BigInt(genreHits));
  plain = wrapLong(
    plain + TAG_POINTS * BigInt(Math.min(tagHits, TAG_HITS_MAX)),
  );
  plain = wrapLong(plain + (themeStudio ? STUDIO_POINTS : 0n));
  plain = wrapLong(plain - (guestOnly ? GUEST_ONLY_POINTS : 0n));
  plain = wrapLong(plain + (anchor ? ANCHOR_POINTS : 0n));
  plain = wrapLong(plain + (kidOnKid ? KID_POINTS : 0n));
  plain = wrapLong(plain + (formatFits ? FORMAT_POINTS : 0n));
  plain = wrapLong(
    plain +
      (candidateMs > 0n ? wrapLong(TONE_POINTS * toneMs) / candidateMs : 0n),
  );
  return wrapLong(plain << FRAC_BITS);
}
