// What a channel shows where it has no mark: two characters of its name. Ported from the reference's
// core/ui/.../mark/MarkInitials.kt (`markInitialsOf`, `markFallbackInitialsOf`) and feature/guide/.../MarkInitials.kt
// (`markBandOf`, `assignInitials`). Case mapping is the locale-free `toUpperCase` / `toLowerCase` (Kotlin's Locale.ROOT).

const STOP_WORDS = new Set(["the", "a", "an", "of", "in", "and"]);
const FALLBACK = "?";

/** Code points of `text` (a surrogate pair is one). */
function points(text: string): string[] {
  return Array.from(text);
}

// Java's Character.isLetterOrDigit (letters and decimal digits), plus the reference's extra word parts: non-spacing and
// spacing combining marks, and math, currency, modifier and other symbols.
const WORD_PART = /^[\p{L}\p{Nd}\p{Mn}\p{Mc}\p{Sm}\p{Sc}\p{Sk}\p{So}]$/u;

/** The words of `name` without stop words, punctuation or apostrophes; hyphens and other punctuation split words. */
function significantWords(name: string): string[] {
  const words: string[] = [];
  let current = "";
  for (const cp of points(name)) {
    if (cp === "'" || cp === "’") continue;
    if (WORD_PART.test(cp)) {
      current += cp;
    } else if (current !== "") {
      words.push(current);
      current = "";
    }
  }
  if (current !== "") words.push(current);
  return words.filter((w) => !STOP_WORDS.has(w.toLowerCase()));
}

/** Case mapping can turn one code point into several (a German sharp s); keep the original then. */
function oneCodePoint(mapped: string, original: string): string {
  return points(mapped).length === 1 ? mapped : original;
}

function upperFirst(word: string): string {
  const first = points(word)[0];
  return oneCodePoint(first.toUpperCase(), first);
}

/** A capital and the next letter in lower case. A one-character word gives one character. */
function singleWord(word: string): string {
  const cps = points(word);
  const first = upperFirst(word);
  if (cps.length < 2) return first;
  return first + oneCodePoint(cps[1].toLowerCase(), cps[1]);
}

/**
 * Two-character initials for a channel called `name`, as the guide draws them where a channel has no mark. Two or more
 * significant words give the first letters of the first and the last; one word gives its first two letters. Never
 * throws; an empty name gives "?"; the result is never more than two code points.
 */
export function markInitialsOf(name: string): string {
  const words = significantWords(name);
  if (words.length === 0) return FALLBACK;
  if (words.length === 1) return singleWord(words[0]);
  return upperFirst(words[0]) + upperFirst(words[words.length - 1]);
}

/**
 * The first word's initials alone, for a channel whose `markInitialsOf` another channel in its band already has; null
 * when `name` has fewer than two significant words.
 */
export function markFallbackInitialsOf(name: string): string | null {
  const words = significantWords(name);
  return words.length > 1 ? singleWord(words[0]) : null;
}

/**
 * The tile families, in number order: a band per hundred from Kids (1 to 99) to Premium (500 to 599), then 600 and up
 * ("beyond", the reference's Custom band, named for its place here).
 */
export const MARK_BANDS = [
  "kids",
  "general",
  "drama",
  "genre",
  "world",
  "premium",
  "beyond",
] as const;
export type MarkBand = (typeof MARK_BANDS)[number];

const NUMBERED_BANDS: readonly MarkBand[] = MARK_BANDS.slice(0, -1);
const NUMBERS_PER_BAND = 100;

/** The band a channel number falls in. */
export function markBandOf(number: number): MarkBand {
  if (number < 1) return "kids";
  return NUMBERED_BANDS[Math.floor(number / NUMBERS_PER_BAND)] ?? "beyond";
}

/** What the initials rules need to know about a channel. */
export interface MarkChannel {
  readonly id: string;
  readonly number: number;
  readonly name: string;
}

/**
 * Initials for each channel. Each band is processed in number order (then name). A channel whose initials are already
 * taken in its band falls back to its first word alone; if that is taken too it is kept as it is.
 */
export function assignInitials(
  channels: readonly MarkChannel[],
): Map<string, string> {
  const result = new Map<string, string>();
  const bands = new Map<MarkBand, MarkChannel[]>();
  for (const channel of channels) {
    const band = markBandOf(channel.number);
    bands.set(band, [...(bands.get(band) ?? []), channel]);
  }
  for (const band of bands.values()) {
    const taken = new Set<string>();
    const ordered = [...band].sort(
      (a, b) => a.number - b.number || compareCodeUnits(a.name, b.name),
    );
    for (const channel of ordered) {
      let initials = markInitialsOf(channel.name);
      if (taken.has(initials)) {
        initials = markFallbackInitialsOf(channel.name) ?? initials;
      }
      taken.add(initials);
      result.set(channel.id, initials);
    }
  }
  return result;
}

/** Order by code unit, not by locale (Kotlin's String compareTo). */
function compareCodeUnits(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
