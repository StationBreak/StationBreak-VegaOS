// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { cleanStudioName, foldNameAscii } from "../../model/nameFold";

/** The name of a matcher's kind (the Kotlin `NameMatcher` subtypes). */
export const NAME_MATCHER_KINDS = [
  "exact",
  "prefix",
  "contains",
  "word",
] as const;

export type NameMatcherKind = (typeof NAME_MATCHER_KINDS)[number];

/**
 * A way to match a name, worked out on folded text with no regex. A matcher's `folded` name goes through the studio
 * clean and the ASCII fold of docs/rules-format.md, "String matching" (the same fold the studio source uses);
 * `matcherMatches` takes a name already folded the same way (see `foldMatcherName`), so a loop over many names folds
 * each once.
 */
export type NameMatcher =
  NameMatcherExact | NameMatcherPrefix | NameMatcherContains | NameMatcherWord;

/** The whole name equals `name`. */
export interface NameMatcherExact {
  readonly kind: "exact";
  readonly name: string;
  /** The matcher's name, cleaned and folded. */
  readonly folded: string;
}

/** The name starts with `name`. */
export interface NameMatcherPrefix {
  readonly kind: "prefix";
  readonly name: string;
  readonly folded: string;
}

/** The name has `name` anywhere in it. */
export interface NameMatcherContains {
  readonly kind: "contains";
  readonly name: string;
  readonly folded: string;
}

/**
 * The name has `name` as whole words: the characters on either side of it are not letters, digits or "_". The folded
 * name must start and end with a letter or digit, because a boundary next to punctuation is not a word boundary and the
 * match would mean something different.
 */
export interface NameMatcherWord {
  readonly kind: "word";
  readonly name: string;
  readonly folded: string;
}

/** `name` through the studio clean and the ASCII fold: the form `matcherMatches` reads (`NameMatcher.fold`). */
export function foldMatcherName(name: string): string {
  return foldNameAscii(cleanStudioName(name));
}

function foldedNonEmpty(name: string): string {
  const folded = foldMatcherName(name);
  if (folded.length === 0) throw new RangeError("A matcher needs a name");
  return folded;
}

/** Throws `RangeError` when `name` folds to nothing. */
export function exactMatcher(name: string): NameMatcherExact {
  return { kind: "exact", name, folded: foldedNonEmpty(name) };
}

/** Throws `RangeError` when `name` folds to nothing. */
export function prefixMatcher(name: string): NameMatcherPrefix {
  return { kind: "prefix", name, folded: foldedNonEmpty(name) };
}

/** Throws `RangeError` when `name` folds to nothing. */
export function containsMatcher(name: string): NameMatcherContains {
  return { kind: "contains", name, folded: foldedNonEmpty(name) };
}

/** Throws `RangeError` when `name` folds to nothing, or its folded form does not start and end with a letter or digit. */
export function wordMatcher(name: string): NameMatcherWord {
  const folded = foldedNonEmpty(name);
  const edges = isAlnum(folded[0]) && isAlnum(folded[folded.length - 1]);
  if (!edges) {
    throw new RangeError("A word starts and ends with a letter or digit");
  }
  return { kind: "word", name, folded };
}

/** True when `foldedName` (already through `foldMatcherName`) matches. */
export function matcherMatches(
  matcher: NameMatcher,
  foldedName: string,
): boolean {
  switch (matcher.kind) {
    case "exact":
      return foldedName === matcher.folded;
    case "prefix":
      return foldedName.startsWith(matcher.folded);
    case "contains":
      return foldedName.includes(matcher.folded);
    case "word":
      return wordMatches(matcher.folded, foldedName);
  }
}

function wordMatches(folded: string, foldedName: string): boolean {
  let from = foldedName.indexOf(folded);
  while (from >= 0) {
    const end = from + folded.length;
    const startsWord = from === 0 || !isWordChar(foldedName[from - 1]);
    const endsWord = end === foldedName.length || !isWordChar(foldedName[end]);
    if (startsWord && endsWord) return true;
    from = foldedName.indexOf(folded, from + 1);
  }
  return false;
}

function isAlnum(c: string): boolean {
  return (c >= "a" && c <= "z") || (c >= "0" && c <= "9");
}

function isWordChar(c: string): boolean {
  return isAlnum(c) || c === "_";
}

/** What a recipe's anchor names. */
export const ANCHOR_KINDS = ["collection", "title", "studio"] as const;

export type AnchorKind = (typeof ANCHOR_KINDS)[number];

/** One anchor of a theme: a collection, a title (a series or a film) or a studio that `match` picks out by name. */
export interface Anchor {
  readonly kind: AnchorKind;
  readonly match: NameMatcher;
}

/** What a themed channel promises about its shape. */
export const FORMAT_PROMISES = ["films", "shortSeries"] as const;

export type FormatPromise = (typeof FORMAT_PROMISES)[number];

/**
 * What makes a recipe themed: `anchors` (the sources it is built round), `themeStudios` (studios whose items fit it),
 * a `format` promise, and `animeOnly` for a channel that airs anime alone.
 *
 * `adultSignalOnGenreEntry` (catalog 17, #1154) is curation data, not rules: it is never written to a channel's rules, a lineup
 * file or the rules format. When set, a title the channel's genre source brings in must also show an adult signal (a decisive
 * rating of PG-13 / TV-14 or higher; see `admits`), or reach the channel another way (one of the recipe's tag sources, a theme
 * studio or studio anchor, or an anchor). A title with no rating is not admitted through the genre alone. The curation reads
 * it; nothing else does.
 *
 * `keepOutTitles` (catalog 19, #1030) is curation data of the same kind: a title or film whose name one of them matches is
 * never a candidate of the channel, so it can neither home nor guest there. It is not in any channel's rules, the rules format
 * or a stored file.
 *
 * Both are optional and default to off, as in the reference; no shipped recipe sets either until the catalog PR.
 */
export interface Theme {
  readonly anchors: readonly Anchor[];
  readonly themeStudios: readonly NameMatcher[];
  readonly format: FormatPromise | null;
  readonly animeOnly: boolean;
  readonly adultSignalOnGenreEntry?: boolean;
  readonly keepOutTitles?: readonly NameMatcher[];
}
