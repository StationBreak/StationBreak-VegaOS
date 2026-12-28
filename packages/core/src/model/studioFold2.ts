// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from StudioFold2.kt (ADR-0026, studio fold 2).
//
// Studio fold 2 (ADR-0026, "The sets" and "The pass"). Every table below is a fixed list of code points copied from
// the ADR, never the platform's idea of whitespace, control, format, letter or case, so every JavaScript runtime
// gives the same key. The tables are frozen: a change is a new fold version.

import { memoByString } from "../primitives/memoByString";

const ZWNJ = 0x200c;
const ZWJ = 0x200d;
const FIRST_SUPPLEMENTARY = 0x10000;
const HIGH_BASE = 0xd800;
const LOW_BASE = 0xdc00;
const SURROGATE_BITS = 10;
const LOW_BITS = 0x3ff;
const CASE_GAP = 0x61 - 0x41;
const UPPER_A = 0x41;
const UPPER_Z = 0x5a;
const LATIN_END = 0x024f;

/** One inclusive code-point range, the Kotlin `IntRange`. */
type CodePointRange = readonly [number, number];

// Space set S (Unicode Zs).
const SPACE_SET: readonly CodePointRange[] = [
  [0x0020, 0x0020],
  [0x00a0, 0x00a0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
];

// Blank and break set B.
const BLANK_AND_BREAK_SET: readonly CodePointRange[] = [
  [0x0009, 0x000d],
  [0x001c, 0x001f],
  [0x0085, 0x0085],
  [0x2028, 0x2029],
  [0x115f, 0x1160],
  [0x2800, 0x2800],
  [0x3164, 0x3164],
  [0xffa0, 0xffa0],
];

// Dropped set D, part 1: fold 1's dropped set (docs/rules-format.md, Studio names).
const DROPPED_FOLD_1: readonly CodePointRange[] = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x0600, 0x0605],
  [0x061c, 0x061c],
  [0x06dd, 0x06dd],
  [0x070f, 0x070f],
  [0x0890, 0x0891],
  [0x08e2, 0x08e2],
  [0x180e, 0x180e],
  [0x200b, 0x200b],
  [0x200e, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x206f],
  [0xfeff, 0xfeff],
  [0xfff9, 0xfffb],
  [0x110bd, 0x110bd],
  [0x110cd, 0x110cd],
  [0x13430, 0x1343f],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  [0xe0001, 0xe0001],
  [0xe0020, 0xe007f],
];

// Dropped set D, part 2: Default_Ignorable_Code_Point of Unicode 15.1.0 DerivedCoreProperties.txt, reserved code
// points included, less U+200C and U+200D. The vector generator checks this list against that file.
const DROPPED_DEFAULT_IGNORABLE: readonly CodePointRange[] = [
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180d],
  [0x180e, 0x180e],
  [0x180f, 0x180f],
  [0x200b, 0x200b],
  [0x200e, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2065, 0x2065],
  [0x2066, 0x206f],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfff8],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0000],
  [0xe0001, 0xe0001],
  [0xe0002, 0xe001f],
  [0xe0020, 0xe007f],
  [0xe0080, 0xe00ff],
  [0xe0100, 0xe01ef],
  [0xe01f0, 0xe0fff],
];

// Dropped set D, part 3: U+2800 (Braille pattern blank), which is not default-ignorable.
const DROPPED_EXTRA: readonly CodePointRange[] = [[0x2800, 0x2800]];

// Gap set G: what shows as a space or a blank and that fold 1 keeps, as itself or as U+0020: S, and these.
const GAP_EXTRA: readonly CodePointRange[] = [
  [0x0009, 0x000a],
  [0x000d, 0x000d],
  [0x2028, 0x2029],
  [0x115f, 0x1160],
  [0x2800, 0x2800],
  [0x3164, 0x3164],
  [0xffa0, 0xffa0],
];

// Removed set R = S u B u D, merged into one sorted list of disjoint ranges once, for a binary search.
const REMOVED: readonly number[] = merged([
  ...SPACE_SET,
  ...BLANK_AND_BREAK_SET,
  ...DROPPED_FOLD_1,
  ...DROPPED_DEFAULT_IGNORABLE,
  ...DROPPED_EXTRA,
]);

const GAP: readonly number[] = merged([...SPACE_SET, ...GAP_EXTRA]);

const COMBINING_MARKS: CodePointRange = [0x0300, 0x036f];

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function isSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdfff;
}

/** Ranges as a flat sorted array `[start0, end0, start1, end1, ...]` of disjoint, non-adjacent ranges. */
function merged(ranges: readonly CodePointRange[]): number[] {
  const out: number[] = [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  for (const [low, high] of sorted) {
    if (out.length > 0 && low <= out[out.length - 1] + 1) {
      out[out.length - 1] = Math.max(out[out.length - 1], high);
    } else {
      out.push(low, high);
    }
  }
  return out;
}

function inRanges(ranges: readonly number[], cp: number): boolean {
  let low = 0;
  let high = ranges.length / 2 - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (cp < ranges[2 * mid]) {
      high = mid - 1;
    } else if (cp > ranges[2 * mid + 1]) {
      low = mid + 1;
    } else {
      return true;
    }
  }
  return false;
}

/** Whether [cp] is in the removed set R of studio fold 2 (S, B and D together). */
export function isRemovedByStudioKey2(cp: number): boolean {
  return inRanges(REMOVED, cp);
}

/** Whether [cp] is in the gap set G of studio fold 2. */
export function isGapForStudioKey2(cp: number): boolean {
  return inRanges(GAP, cp);
}

/** Whether [cp] is in the Latin range L of studio fold 2: U+0000 to U+024F and U+0300 to U+036F. */
export function isLatinForStudioKey2(cp: number): boolean {
  return (
    (cp >= 0 && cp <= LATIN_END) ||
    (cp >= COMBINING_MARKS[0] && cp <= COMBINING_MARKS[1])
  );
}

function studioKey2Uncached(text: string): string {
  const pass = new StudioKey2Pass();
  let i = 0;
  while (i < text.length) {
    const ch = text.charCodeAt(i);
    const next = i + 1 < text.length ? text.charCodeAt(i + 1) : -1;
    if (isHighSurrogate(ch) && isLowSurrogate(next)) {
      pass.read(
        FIRST_SUPPLEMENTARY +
          ((ch - HIGH_BASE) << SURROGATE_BITS) +
          (next - LOW_BASE),
      );
      i += 2;
    } else {
      if (!isSurrogate(ch)) pass.read(ch);
      i++;
    }
  }
  return pass.key();
}

/**
 * The studio fold 2 key of [text] (ADR-0026, "The pass"): two studio names match when their keys are equal code point
 * for code point. One pass by code point, keeping the last kept code point and a gap flag:
 * 1. a surrogate that is not half of a pair is removed;
 * 2. a code point of the removed set R (spaces, blanks and breaks, default-ignorables, U+2800) is removed, and sets
 *    the gap flag when it is in the gap set G;
 * 3. U+200C or U+200D is removed when nothing is kept yet, the last kept code point is Latin (U+0000 to U+024F, U+0300
 *    to U+036F) or the gap flag is on, and kept otherwise;
 * 4. anything else is kept, `A` to `Z` written as `a` to `z`.
 *
 * Every keep clears the gap flag. No trim, no collapse, no normalisation, no locale. Idempotent, and the key of studio
 * fold 1's result ([cleanStudioName] then [foldNameAscii]) is the key of the raw name. An empty key is possible (a
 * name of spaces or blanks only). [cleanStudioName] is studio fold 1 and is unchanged.
 */
export const studioKey2 = memoByString(studioKey2Uncached);

/** The state of one [studioKey2] pass: the key so far, the last kept code point (-1 for none) and the gap flag. */
class StudioKey2Pass {
  private readonly out: string[] = [];

  private lastKept = -1;

  private gap = false;

  read(cp: number): void {
    if (isRemovedByStudioKey2(cp)) {
      this.gap = this.gap || isGapForStudioKey2(cp);
    } else if ((cp !== ZWNJ && cp !== ZWJ) || this.keepsJoiner()) {
      this.append(cp >= UPPER_A && cp <= UPPER_Z ? cp + CASE_GAP : cp);
      this.lastKept = cp;
      this.gap = false;
    }
  }

  key(): string {
    return this.out.join("");
  }

  private keepsJoiner(): boolean {
    return (
      this.lastKept >= 0 && !isLatinForStudioKey2(this.lastKept) && !this.gap
    );
  }

  private append(cp: number): void {
    if (cp < FIRST_SUPPLEMENTARY) {
      this.out.push(String.fromCharCode(cp));
    } else {
      const offset = cp - FIRST_SUPPLEMENTARY;
      this.out.push(
        String.fromCharCode(
          HIGH_BASE + (offset >> SURROGATE_BITS),
          LOW_BASE + (offset & LOW_BITS),
        ),
      );
    }
  }
}

/** [names] through [studioKey2], in order; a name whose key is empty is dropped (one key per name otherwise). */
export function studioKeys2(names: readonly string[]): readonly string[] {
  const out: string[] = [];
  for (const name of names) {
    const key = studioKey2(name);
    if (key.length > 0) out.push(key);
  }
  return out;
}
