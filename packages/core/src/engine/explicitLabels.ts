// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { BOARD_PREFIXES } from "./boardRatings";
import { EXPLICIT, ratingLevelOf } from "./ratingMap";

// Ported from ExplicitLabels.kt. The wider reading of the Explicit tier (`kid-hold-15`, #1143), on top of the one prefix
// rule of the rating map: an adult-only label of `EXPLICIT` is Explicit after any words and a `-`, `:`, `/` or space
// (`Japan R18+`, `USA:NC-17`, `England:R18`), and with a trailing parenthesis dropped (`R18 (sex)`, `Japan R18+ (sex)`).
// Only the Explicit check reads this: no level changes, and nothing that was Explicit stops being so. Fail up: a prefix is
// anything before a separator (hyphen, digit, accent or script included), so a board this code has not heard of is still
// caught. A rating over `MAX_LENGTH` characters is not read here (it was not Explicit before either). Pure.

const OPEN = "(";
const CLOSE = ")";
const LEVEL_X = 7;
const CODE_LENGTH = 2;
const MAX_LENGTH = 64;
const SEPARATORS: ReadonlySet<string> = new Set(["-", ":", "/", " "]);

function trimEndSpaces(s: string): string {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 0x20) end--;
  return s.slice(0, end);
}

function trimSpaces(s: string): string {
  let start = 0;
  while (start < s.length && s.charCodeAt(start) === 0x20) start++;
  return trimEndSpaces(s.slice(start));
}

// Every trailing parenthesised group is dropped: `R18 (sex) (a)` is `R18`.
function withoutParenthesis(key: string): string {
  let text = trimEndSpaces(key);
  while (text.endsWith(CLOSE) && text.lastIndexOf(OPEN) > 0) {
    text = trimEndSpaces(text.slice(0, text.lastIndexOf(OPEN)));
  }
  return text;
}

function isLabel(text: string): boolean {
  return EXPLICIT.has(text) || EXPLICIT.has(text.replace(/ /g, ""));
}

function knownCountry(prefix: string): boolean {
  return BOARD_PREFIXES.has(prefix) || prefix.length === CODE_LENGTH;
}

// Some separator splits `key` into a prefix and an Explicit label: one of `EXPLICIT`, or, after a country the map knows by
// name or by a two-letter code, a label its table reads as level 7 (`Singapore R21`).
function reads(key: string): boolean {
  for (let i = 0; i < key.length; i++) {
    if (!SEPARATORS.has(key[i])) continue;
    const prefix = trimSpaces(key.slice(0, i));
    const label = trimSpaces(key.slice(i + 1));
    if (
      prefix.length > 0 &&
      (isLabel(label) ||
        (knownCountry(prefix) &&
          ratingLevelOf(`${prefix}-${label}`) === LEVEL_X))
    ) {
      return true;
    }
  }
  return false;
}

/** Whether `key`, cleaned as `isExplicit` cleans a rating, is an Explicit label after a prefix. */
export function explicitAfterPrefix(key: string): boolean {
  if (key.length > MAX_LENGTH) return false;
  const bare = withoutParenthesis(key);
  return (
    reads(key) ||
    (bare !== trimEndSpaces(key) && (isLabel(bare) || reads(bare)))
  );
}
