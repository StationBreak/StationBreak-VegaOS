// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { trimWhitespace } from "./kotlinText";

/**
 * Language codes as the server reports them, made comparable. Jellyfin sends ISO 639-2 codes, and
 * files disagree on the "bibliographic" and "terminologic" forms of the same language (`ger` and
 * `deu`), and some carry the two-letter code. [canonical] folds all of those to one form: the
 * two-letter code where the language has one, else the lowercase three-letter code. Two tracks are
 * in the same language when their canonical codes are equal.
 */

/** The languages worth folding: two-letter code, then every three-letter spelling of it. */
const FOLDED: ReadonlyMap<string, readonly string[]> = new Map<
  string,
  readonly string[]
>([
  ["ar", ["ara"]],
  ["bg", ["bul"]],
  ["ca", ["cat"]],
  ["cs", ["cze", "ces"]],
  ["da", ["dan"]],
  ["de", ["ger", "deu"]],
  ["el", ["gre", "ell"]],
  ["en", ["eng"]],
  ["es", ["spa"]],
  ["et", ["est"]],
  ["fa", ["per", "fas"]],
  ["fi", ["fin"]],
  ["fr", ["fre", "fra"]],
  ["he", ["heb"]],
  ["hi", ["hin"]],
  ["hr", ["hrv"]],
  ["hu", ["hun"]],
  ["id", ["ind"]],
  ["is", ["ice", "isl"]],
  ["it", ["ita"]],
  ["ja", ["jpn"]],
  ["ko", ["kor"]],
  ["lt", ["lit"]],
  ["lv", ["lav"]],
  ["nl", ["dut", "nld"]],
  ["no", ["nor", "nob", "nb"]],
  ["pl", ["pol"]],
  ["pt", ["por"]],
  ["ro", ["rum", "ron"]],
  ["ru", ["rus"]],
  ["sk", ["slo", "slk"]],
  ["sl", ["slv"]],
  ["sr", ["srp"]],
  ["sv", ["swe"]],
  ["th", ["tha"]],
  ["tr", ["tur"]],
  ["uk", ["ukr"]],
  ["vi", ["vie"]],
  ["zh", ["chi", "zho"]],
]);

/** Every spelling of a language mapped to the folded two-letter form. */
const BY_SPELLING: ReadonlyMap<string, string> = (() => {
  const bySpelling = new Map<string, string>();
  for (const [two, threes] of FOLDED) {
    bySpelling.set(two, two);
    for (const three of threes) bySpelling.set(three, two);
  }
  return bySpelling;
})();

/**
 * Codes that say there is no language to speak of: undetermined, no linguistic content, multiple,
 * uncoded.
 */
const NONE: ReadonlySet<string> = new Set([
  "und",
  "zxx",
  "mul",
  "mis",
  "unk",
  "",
]);

/** Kotlin's `String.substringBefore(delimiter)`: the part before the first delimiter, or all of it. */
function substringBefore(value: string, delimiter: string): string {
  const index = value.indexOf(delimiter);
  return index < 0 ? value : value.slice(0, index);
}

/** The comparable form of [code]; null when [code] is missing or says "no language". */
function canonical(code: string | null): string | null {
  const folded = substringBefore(
    substringBefore(trimWhitespace(code ?? "").toLowerCase(), "-"),
    "_",
  );
  if (NONE.has(folded)) return null;
  return BY_SPELLING.get(folded) ?? folded;
}

/** True when both are known and name the same language. */
function same(a: string | null, b: string | null): boolean {
  const left = canonical(a);
  if (left === null) return false;
  return left === canonical(b);
}

export const LanguageCodes = { canonical, same } as const;
