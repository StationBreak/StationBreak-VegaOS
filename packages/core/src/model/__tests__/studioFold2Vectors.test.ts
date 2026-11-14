// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from StudioFold2Test.kt.

import { cleanStudioName, foldNameAscii, NameFolds } from "../nameFold";
import {
  isGapForStudioKey2,
  isLatinForStudioKey2,
  isRemovedByStudioKey2,
  studioKey2,
  studioKeys2,
} from "../studioFold2";
import { loadVectorFile } from "../../testing/vectors";

/** One inclusive code-point range as the vector file writes it: two 4-to-6-digit upper case hex strings. */
type Range = [string, string];

/** The shape of `studio-fold-2.json`, the file `StudioFold2Test.kt` reads. */
interface StudioFold2VectorFile {
  sets: {
    S: Range[];
    B: Range[];
    G: Range[];
    L: Range[];
    D: {
      fold1Dropped: Range[];
      defaultIgnorable: Range[];
      extra: Range[];
    };
  };
  vectors: { name: string; input: string; fold1: string; key: string }[];
}

const HEX = 16;
const MIN_VECTORS = 300;
const MAX_CODE_POINT = 0x10ffff;
const SUPPLEMENTARY = 0x10000;
const HIGH_BASE = 0xd800;
const LOW_BASE = 0xdc00;
const SURROGATE_BITS = 10;
const LOW_BITS = 0x3ff;
const SURROGATE_FIRST = 0xd800;
const SURROGATE_LAST = 0xdfff;
const SPACE = 0x20;
const RANDOM_SEED = 26;
const RANDOM_NAMES = 20_000;
const MAX_RANDOM_LENGTH = 12;
const MAX_MISMATCHES = 20;

/** The two whole-code-point sweeps check over a million code points each: seconds, not milliseconds. */
const SWEEP_TIMEOUT_MS = 60_000;

const file = loadVectorFile<StudioFold2VectorFile>("studio-fold-2.json");
const vectors = file.vectors;

/** Studio fold 1: `cleanStudioName` then `foldNameAscii`, as `StudioFold2Test.kt`'s `fold1`. */
const fold1 = (text: string): string => foldNameAscii(cleanStudioName(text));

/** [text] as Kotlin's `show` writes it: one `U+xxxx` group per UTF-16 code unit, lower case hex. */
function show(text: string): string {
  const parts: string[] = [];
  for (let i = 0; i < text.length; i++) {
    parts.push(`U+${text.charCodeAt(i).toString(HEX).padStart(4, "0")}`);
  }
  return `[${parts.join(", ")}]`;
}

/** The [cp]th code point as its UTF-16 code units. */
function codePoint(cp: number): string {
  if (cp < SUPPLEMENTARY) return String.fromCharCode(cp);
  const offset = cp - SUPPLEMENTARY;
  return String.fromCharCode(
    HIGH_BASE + (offset >> SURROGATE_BITS),
    LOW_BASE + (offset & LOW_BITS),
  );
}

/**
 * The file's ranges merged into one sorted array `[start0, end0, start1, end1, ...]`, the same merge the code does, so
 * `contains(flat, cp)` is the file's `ranges.any { cp in it }` without a scan of every range per code point.
 */
function toFlat(ranges: readonly Range[]): number[] {
  const sorted = ranges
    .map(([low, high]): [number, number] => [
      parseInt(low, HEX),
      parseInt(high, HEX),
    ])
    .sort((a, b) => a[0] - b[0]);
  const out: number[] = [];
  for (const [low, high] of sorted) {
    if (out.length > 0 && low <= out[out.length - 1] + 1) {
      out[out.length - 1] = Math.max(out[out.length - 1], high);
    } else {
      out.push(low, high);
    }
  }
  return out;
}

function contains(flat: readonly number[], cp: number): boolean {
  let low = 0;
  let high = flat.length / 2 - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (cp < flat[2 * mid]) {
      high = mid - 1;
    } else if (cp > flat[2 * mid + 1]) {
      low = mid + 1;
    } else {
      return true;
    }
  }
  return false;
}

/** A small deterministic 32-bit xorshift, standing in for the Kotlin test's seeded `Random`. */
function xorshift32(seed: number): () => number {
  let state = seed >>> 0 || 0x1a2b3c4d;
  return () => {
    state = (state ^ (state << 13)) >>> 0;
    state = (state ^ (state >>> 17)) >>> 0;
    state = (state ^ (state << 5)) >>> 0;
    return state;
  };
}

/** The alphabet of the random-name property test, the code points the pass treats specially. */
const alphabet: readonly string[] = [
  "a",
  "Z",
  "e\u0301",
  "\u024F",
  "\u0250",
  "\u036F",
  "\u0370",
  "\u6771",
  "\u0915",
  "\u094D",
  "\u200C",
  "\u200D",
  " ",
  "\u00A0",
  "\u3000",
  "\u2009",
  "\t",
  "\n",
  "\r",
  "\u000B",
  "\u000C",
  "\u001C",
  "\u0085",
  "\u2028",
  "\u2029",
  "\u115F",
  "\u3164",
  "\u2800",
  "\uFFA0",
  "\u034F",
  "\u200B",
  "\u2065",
  "\uFE0F",
  "\u00AD",
  "\uD800",
  "\uDC00",
  "\uDB40\uDC02",
  "\uDB40\uDC01",
  "\uD83C\uDFAC",
];

test("the vector file holds enough vectors", () => {
  expect(vectors.length).toBeGreaterThanOrEqual(MIN_VECTORS);
});

test.each(vectors)("vector $name gives its key", (row) => {
  expect(show(studioKey2(row.input))).toBe(show(row.key));
});

// The file gives fold 1 of each input too, so a port can check the second property; ours must agree with it.
test.each(vectors)("vector $name gives its fold 1 answer", (row) => {
  expect(show(fold1(row.input))).toBe(show(row.fold1));
});

test.each(vectors)("fold 2 is idempotent on vector $name", (row) => {
  const key = studioKey2(row.input);
  expect(show(studioKey2(key))).toBe(show(key));
});

test.each(vectors)("fold 2 of fold 1 is fold 2 on vector $name", (row) => {
  const input = row.input;
  expect(show(studioKey2(fold1(input)))).toBe(show(studioKey2(input)));
});

test.each([
  "Walt\u2009\u200DDisney",
  "\u3000\u200DWalt Disney",
  "Walt\u3000\u200DDisney",
  "Walt\u3164Disney",
  "Walt\u000BDisney",
  "Walt\u0085Disney",
  "Walt  Disney",
  "WaltDisney",
])("the reported case %p matches Walt Disney", (spelling) => {
  const key = studioKey2("Walt Disney");
  expect(key).toBe("waltdisney");
  expect(studioKey2(spelling)).toBe(key);
});

// The tables in the code are exactly the sets the file lists: every code point, so a typo in a range shows. The
// mismatches are collected and asserted once: a million `expect` calls would cost far more than the sweep.
test(
  "the tables are the sets of the file",
  () => {
    const sets = file.sets;
    const dropped = sets.D;
    const removed = toFlat([
      ...sets.S,
      ...sets.B,
      ...dropped.fold1Dropped,
      ...dropped.defaultIgnorable,
      ...dropped.extra,
    ]);
    const gap = toFlat(sets.G);
    const latin = toFlat(sets.L);
    const mismatches: string[] = [];
    for (let cp = 0; cp <= MAX_CODE_POINT; cp++) {
      const name = `U+${cp.toString(HEX)}`;
      if (isRemovedByStudioKey2(cp) !== contains(removed, cp)) {
        mismatches.push(`R ${name}`);
      }
      if (isGapForStudioKey2(cp) !== contains(gap, cp)) {
        mismatches.push(`G ${name}`);
      }
      if (isLatinForStudioKey2(cp) !== contains(latin, cp)) {
        mismatches.push(`L ${name}`);
      }
      if (mismatches.length >= MAX_MISMATCHES) break;
    }
    expect(mismatches).toEqual([]);
  },
  SWEEP_TIMEOUT_MS,
);

// ADR-0026, Properties: fold 1's dropped, mapped and trimmed sets are inside R; G holds its mapped and trimmed sets
// and nothing of its dropped set. Read from fold 1's behaviour on every code point, not from its tables.
test(
  "everything fold 1 drops, maps or trims is removed by fold 2",
  () => {
    const failures: string[] = [];
    for (let cp = 0; cp <= MAX_CODE_POINT; cp++) {
      if (cp >= SURROGATE_FIRST && cp <= SURROGATE_LAST) continue;
      const c = codePoint(cp);
      const inside = cleanStudioName(`a${c}b`);
      const name = `U+${cp.toString(HEX)}`;
      if (inside === "ab") {
        if (!isRemovedByStudioKey2(cp)) {
          failures.push(`fold 1 drops ${name}, so ${name} is not in R`);
        }
        if (isGapForStudioKey2(cp)) {
          failures.push(`fold 1 drops ${name}, so ${name} is in G`);
        }
      } else if (inside === "a b") {
        if (cp !== SPACE) {
          if (!isRemovedByStudioKey2(cp)) {
            failures.push(
              `fold 1 maps ${name} to a space, so ${name} is not in R`,
            );
          }
          if (!isGapForStudioKey2(cp)) {
            failures.push(
              `fold 1 maps ${name} to a space, so ${name} is not in G`,
            );
          }
        }
      } else if (inside !== `a${c}b`) {
        failures.push(`fold 1 changed ${name} to ${show(inside)}`);
      }
      if (inside !== "ab" && cleanStudioName(`${c}a`) === "a") {
        if (!isRemovedByStudioKey2(cp)) {
          failures.push(`fold 1 trims ${name}, so ${name} is not in R`);
        }
        if (!isGapForStudioKey2(cp)) {
          failures.push(`fold 1 trims ${name}, so ${name} is not in G`);
        }
      }
      if (failures.length >= MAX_MISMATCHES) break;
    }
    expect(failures).toEqual([]);
    expect(isRemovedByStudioKey2(SPACE) && isGapForStudioKey2(SPACE)).toBe(
      true,
    );
  },
  SWEEP_TIMEOUT_MS,
);

// The two properties over random names drawn from the code points the pass treats specially. The generator's exact
// sequence need not match Kotlin's; the properties must hold.
test("the properties hold over random names", () => {
  const random = xorshift32(RANDOM_SEED);
  const failures: string[] = [];
  for (let i = 0; i < RANDOM_NAMES; i++) {
    const length = random() % MAX_RANDOM_LENGTH;
    let name = "";
    for (let j = 0; j < length; j++) {
      name += alphabet[random() % alphabet.length];
    }
    const key = studioKey2(name);
    if (show(studioKey2(key)) !== show(key)) {
      failures.push(`${show(name)}: ${show(key)} is not idempotent`);
    }
    if (show(studioKey2(fold1(name))) !== show(key)) {
      failures.push(
        `${show(name)}: fold 1 gives another key than ${show(key)}`,
      );
    }
    if (failures.length >= MAX_MISMATCHES) break;
  }
  expect(failures).toEqual([]);
});

test("a key list drops empty keys and keeps order", () => {
  expect(studioKeys2(["Pixar", "\u3164", "Walt\u00A0Disney", ""])).toEqual([
    "pixar",
    "waltdisney",
  ]);
});

test("ofStudios2 gives the fold 1 list itself when the keys are the fold 1 names", () => {
  const folds = new NameFolds();
  const oneWord = ["pixar", "hbo"];
  expect(folds.ofStudios2(oneWord)).toBe(folds.ofStudios(oneWord));
});

test("ofStudios2 gives fold 2 keys and drops a name with an empty key", () => {
  const folds = new NameFolds();
  expect(folds.ofStudios2(["Walt\u2009Disney", "Pixar"])).toEqual([
    "waltdisney",
    "pixar",
  ]);
  expect(folds.ofStudios2(["\u3164", "Pixar"])).toEqual(["pixar"]);
});
