// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { trimWhitespace } from "./kotlinText";

/**
 * Language codes as the server reports them, made comparable. Jellyfin sends ISO 639-2 codes, and
 * files disagree on the "bibliographic" and "terminologic" forms of the same language (`ger` and
 * `deu`), and some carry the two-letter code. [canonical] folds all of those to one form: the
 * two-letter code where the language has one, else the lowercase three-letter code. Two tracks are
 * in the same language when their canonical codes are equal.
 */

/** The languages worth folding: two-letter code, its English name, then every three-letter spelling of it. */
const FOLDED: ReadonlyMap<
  string,
  { readonly name: string; readonly threes: readonly string[] }
> = new Map(
  (
    [
      ["ar", "Arabic", ["ara"]],
      ["bg", "Bulgarian", ["bul"]],
      ["ca", "Catalan", ["cat"]],
      ["cs", "Czech", ["cze", "ces"]],
      ["da", "Danish", ["dan"]],
      ["de", "German", ["ger", "deu"]],
      ["el", "Greek", ["gre", "ell"]],
      ["en", "English", ["eng"]],
      ["es", "Spanish", ["spa"]],
      ["et", "Estonian", ["est"]],
      ["fa", "Persian", ["per", "fas"]],
      ["fi", "Finnish", ["fin"]],
      ["fr", "French", ["fre", "fra"]],
      ["he", "Hebrew", ["heb"]],
      ["hi", "Hindi", ["hin"]],
      ["hr", "Croatian", ["hrv"]],
      ["hu", "Hungarian", ["hun"]],
      ["id", "Indonesian", ["ind"]],
      ["is", "Icelandic", ["ice", "isl"]],
      ["it", "Italian", ["ita"]],
      ["ja", "Japanese", ["jpn"]],
      ["ko", "Korean", ["kor"]],
      ["lt", "Lithuanian", ["lit"]],
      ["lv", "Latvian", ["lav"]],
      ["nl", "Dutch", ["dut", "nld"]],
      ["no", "Norwegian", ["nor", "nob", "nb"]],
      ["pl", "Polish", ["pol"]],
      ["pt", "Portuguese", ["por"]],
      ["ro", "Romanian", ["rum", "ron"]],
      ["ru", "Russian", ["rus"]],
      ["sk", "Slovak", ["slo", "slk"]],
      ["sl", "Slovenian", ["slv"]],
      ["sr", "Serbian", ["srp"]],
      ["sv", "Swedish", ["swe"]],
      ["th", "Thai", ["tha"]],
      ["tr", "Turkish", ["tur"]],
      ["uk", "Ukrainian", ["ukr"]],
      ["vi", "Vietnamese", ["vie"]],
      ["zh", "Chinese", ["chi", "zho"]],
    ] as ReadonlyArray<readonly [string, string, readonly string[]]>
  ).map(([two, name, threes]) => [two, { name, threes }] as const),
);

/** Every spelling of a language mapped to the folded two-letter form. */
const BY_SPELLING: ReadonlyMap<string, string> = (() => {
  const bySpelling = new Map<string, string>();
  for (const [two, { threes }] of FOLDED) {
    bySpelling.set(two, two);
    for (const three of threes) bySpelling.set(three, two);
  }
  return bySpelling;
})();

/** Two or three ASCII letters, the shape of an ISO 639-1 or 639-2 code. */
const ISO_SHAPE = /^[a-z]{2,3}$/;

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
  const known = BY_SPELLING.get(folded);
  if (known !== undefined) return known;
  // Not in the Kotlin, which keeps any folded text: only an ISO 639 shape (two or three ASCII letters) is a language
  // here. The code is server text and becomes a stored preference, so anything else is no language at all.
  return ISO_SHAPE.test(folded) ? folded : null;
}

/** True when both are known and name the same language. */
function same(a: string | null, b: string | null): boolean {
  const left = canonical(a);
  if (left === null) return false;
  return left === canonical(b);
}

/**
 * The English name of the language [code] names, for a label; null when it is no language, or one this table does not
 * list (the caller then shows the code). The same table as [canonical]: a language folded there has a name here.
 */
function name(code: string | null): string | null {
  const folded = canonical(code);
  return folded === null ? null : (FOLDED.get(folded)?.name ?? null);
}

export const LanguageCodes = { canonical, same, name } as const;
