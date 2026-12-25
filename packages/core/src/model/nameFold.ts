/**
 * The ASCII name fold and the studio-name cleaning of docs/rules-format.md, "String matching", as `NameFold.kt` defines
 * them. Every table here is a fixed list of code points, never the platform's character category, `trim()` or
 * `toLowerCase()`, so the answer is the same in every JavaScript runtime.
 */
import { studioKeys2 } from "./studioFold2";

/** The distance from an ASCII capital to its small letter, `'a' - 'A'`. */
const CASE_GAP = 0x20;
const LAST_ASCII = 0x7f;

const UPPER_A = 0x41;
const UPPER_Z = 0x5a;

const LAST_ASCII_PRINTABLE = 0x7e;
const LINE_SEPARATOR = 0x2028;
const PARAGRAPH_SEPARATOR = 0x2029;
const FIRST_SUPPLEMENTARY = 0x10000;
const HIGH_BASE = 0xd800;
const LOW_BASE = 0xdc00;
const SURROGATE_BITS = 10;

function isUpperAscii(code: number): boolean {
  return code >= UPPER_A && code <= UPPER_Z;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function isSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdfff;
}

/**
 * Folds the ASCII capitals `A` to `Z` to `a` to `z` and changes nothing else. The single definition of the fold is
 * docs/rules-format.md, "String matching"; this is its one implementation. It never calls `toLowerCase()` on a text
 * with anything past ASCII: that would fold `K` (the Kelvin sign) and the Turkish dotted capital I. No trimming, no
 * normalisation.
 *
 * Every UTF-16 surrogate unit is outside `A` to `Z`, so a pair passes through whole. A text with no capital is returned
 * as it is (the same string).
 */
export function foldNameAscii(text: string): string {
  let capitals = false;
  let ascii = true;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code > LAST_ASCII) ascii = false;
    else if (isUpperAscii(code)) capitals = true;
  }
  if (!capitals) return text;
  // On ASCII alone `toLowerCase()` is exactly this fold, and one native call instead of a string per character: this
  // runs for every name the engine matches (#464).
  if (ascii) return text.toLowerCase();
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out += isUpperAscii(code) ? String.fromCharCode(code + CASE_GAP) : text[i];
  }
  return out;
}

/** [names] folded by [foldNameAscii], in order; the same array instance when no name has a capital. */
export function foldNames(names: readonly string[]): readonly string[] {
  let capitals = false;
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    for (let j = 0; j < name.length; j++) {
      if (isUpperAscii(name.charCodeAt(j))) {
        capitals = true;
        break;
      }
    }
    if (capitals) break;
  }
  return capitals ? names.map((name) => foldNameAscii(name)) : names;
}

// The ends of a studio name lose any Unicode space separator (Zs): U+0020, U+00A0, U+1680, U+2000 to U+200A, U+202F,
// U+205F and U+3000. A fixed list, all in the BMP and unchanged since Unicode 6.3, not the platform's character
// category.
const TRIMMED_CODE_POINTS: readonly (readonly [number, number])[] = [
  [0x0020, 0x0020],
  [0x00a0, 0x00a0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
];

// What a studio name loses: C0, DEL and C1 controls, and every format (Cf) code point of Unicode 15 except ZWJ
// (U+200D) and ZWNJ (U+200C), which keep their place in scripts that need them. A fixed table, not the platform's
// character category: the kid hold must give the same answer on every TV, whatever Unicode data its runtime carries.
// Checked against Unicode 15.0 DerivedGeneralCategory: U+2065 is unassigned there, so it is not listed.
const STRIPPED_CODE_POINTS: readonly (readonly [number, number])[] = [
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

/**
 * A studio name as the sync now stores it, for names cached before that cleaning existed, so every reader matches the
 * same text whichever version wrote its cache. Removes C0 and C1 controls, format characters other than ZWJ and ZWNJ
 * (direction controls, the zero-width space, the byte order mark...) and a lone half of a surrogate pair; tab, CR, LF,
 * U+2028 and U+2029 become a space; then the ends lose any Unicode space separator (Zs): U+0020, U+00A0 (no-break
 * space), U+1680, U+2000 to U+200A (en and em spaces...), U+202F, U+205F and U+3000 (ideographic space). Nothing else
 * is collapsed. Idempotent, so a name cleaned at sync time comes through unchanged.
 */
export function cleanStudioName(text: string): string {
  // Nearly every name is already clean, and this runs for each studio of each item: hand such a name straight back (#464).
  if (isClean(text)) return text;
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    const next = i + 1 < text.length ? text.charCodeAt(i + 1) : -1;
    if (isHighSurrogate(code) && next >= 0 && isLowSurrogate(next)) {
      const point =
        FIRST_SUPPLEMENTARY +
        ((code - HIGH_BASE) << SURROGATE_BITS) +
        (next - LOW_BASE);
      if (!isStripped(point)) out.push(text[i], text[i + 1]);
      i += 2;
      continue;
    }
    if (isSurrogate(code)) {
      // A lone half of a surrogate pair is dropped.
    } else if (isSpaced(code)) {
      out.push(" ");
    } else if (!isStripped(code)) {
      out.push(text[i]);
    }
    i++;
  }
  return trimmed(out);
}

// Printable ASCII with no space at either end: nothing here is stripped, spaced or trimmed away.
function isClean(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code > LAST_ASCII_PRINTABLE) return false;
  }
  return (
    text.charCodeAt(0) !== 0x20 && text.charCodeAt(text.length - 1) !== 0x20
  );
}

function isSpaced(code: number): boolean {
  return (
    code === 0x09 ||
    code === 0x0d ||
    code === 0x0a ||
    code === LINE_SEPARATOR ||
    code === PARAGRAPH_SEPARATOR
  );
}

// The ASCII printable range is never stripped, so most characters skip the table.
function isStripped(point: number): boolean {
  if (point >= 0x20 && point <= LAST_ASCII_PRINTABLE) return false;
  return STRIPPED_CODE_POINTS.some(
    ([low, high]) => point >= low && point <= high,
  );
}

function isTrimmed(code: number): boolean {
  return TRIMMED_CODE_POINTS.some(([low, high]) => code >= low && code <= high);
}

/** [units] with every Unicode space separator (Zs) removed from its ends; each entry is one UTF-16 code unit. */
function trimmed(units: readonly string[]): string {
  let start = 0;
  let end = units.length;
  while (start < end && isTrimmed(units[start].charCodeAt(0))) start++;
  while (end > start && isTrimmed(units[end - 1].charCodeAt(0))) end--;
  return units.slice(start, end).join("");
}

/** [names] cleaned ([cleanStudioName]) then folded ([foldNameAscii]), in order; a name left empty is dropped. */
export function foldStudioNames(names: readonly string[]): readonly string[] {
  const out: string[] = [];
  for (const name of names) {
    const cleaned = cleanStudioName(name);
    if (cleaned.length > 0) out.push(foldNameAscii(cleaned));
  }
  return out;
}

/**
 * A list's cache key. A JavaScript `Map` compares arrays by identity, so a list is keyed by its names, each prefixed
 * with its length: no two different lists share a key, whatever characters the names hold (a joining separator would
 * let ["a", "b"] and ["a<sep>b"] collide, unlike Kotlin's `List` equality).
 */
function listKey(list: readonly string[]): string {
  let key = "";
  for (const name of list) key += `${name.length}:${name}`;
  return key;
}

/** Whether [a] and [b] hold the same names in the same order (Kotlin's `List` equality). */
function sameNames(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * The folded names of one snapshot, shared: equal name lists give one folded list, and equal folded names are one
 * string, so the folds cost memory by the number of distinct names and lists, not by the number of items. One is made
 * when a snapshot is mapped and handed to every `RuleItem.primeFolds` and `RuleSeries.primeFolds`. Not thread-safe;
 * the mapping is single-threaded.
 */
export class NameFolds {
  private readonly lists = new Map<string, readonly string[]>();

  private readonly studioLists = new Map<string, readonly string[]>();

  private readonly studioKeyLists = new Map<string, readonly string[]>();

  private readonly names = new Map<string, string>();

  /** The number of distinct name lists that needed a fold, for telling how much sharing there is. */
  get distinctLists(): number {
    return this.lists.size;
  }

  /** The number of distinct folded names held. */
  get distinctNames(): number {
    return this.names.size;
  }

  /** [list] of studio names cleaned ([cleanStudioName]) and folded, shared like [of]. */
  ofStudios(list: readonly string[]): readonly string[] {
    const key = listKey(list);
    const held = this.studioLists.get(key);
    const cleaned =
      held === undefined ? this.intern(foldStudioNames(list)) : held;
    this.studioLists.set(key, cleaned);
    return cleaned;
  }

  /**
   * [list] of studio names through studio fold 2 ([studioKeys2]), a name with an empty key dropped, shared like
   * [ofStudios]. When the keys are the [ofStudios] keys (one-word names, say), that same list is returned: no second
   * list is held.
   */
  ofStudios2(list: readonly string[]): readonly string[] {
    const key = listKey(list);
    const held = this.studioKeyLists.get(key);
    if (held !== undefined) return held;
    const keys = studioKeys2(list);
    const fold1 = this.ofStudios(list);
    const shared = sameNames(keys, fold1) ? fold1 : this.intern(keys);
    this.studioKeyLists.set(key, shared);
    return shared;
  }

  /** [list] folded; the array itself, with no table entry, when no name in it has a capital. */
  of(list: readonly string[]): readonly string[] {
    const key = listKey(list);
    const held = this.lists.get(key);
    return held === undefined ? this.share(list, key) : held;
  }

  private share(list: readonly string[], key: string): readonly string[] {
    const folded = foldNames(list);
    if (folded === list) return list;
    const shared = this.intern(folded);
    this.lists.set(key, shared);
    return shared;
  }

  private intern(names: readonly string[]): readonly string[] {
    return names.map((name) => {
      const held = this.names.get(name);
      if (held !== undefined) return held;
      this.names.set(name, name);
      return name;
    });
  }
}
