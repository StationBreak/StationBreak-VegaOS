// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Ported from NoiseTidy.kt. Input noise removed before a rating, genre or tag is matched (#1088). Runs of spaces are one,
// the ends lose spaces, and the dash variants (U+2010 to U+2015, U+2212, U+FE58, U+FE63, U+FF0D) are `-`. With `anySpace`
// every Unicode space separator, tab, CR and LF counts as a space too; a rating is tidied without it, because the frozen
// `kid-hold-5` vectors pin a tab or a no-break space in a rating as present and off the ladder. Case is untouched. A text
// with no noise is returned as it is. Fixed code point lists, so every TV reads the same.

// [first, last] code unit ranges of the white space of genres and tags.
const SPACES: ReadonlyArray<readonly [number, number]> = [
  [0x09, 0x09], // tab
  [0x0a, 0x0a], // line feed
  [0x0d, 0x0d], // carriage return
  [0x00a0, 0x00a0], // no-break space
  [0x1680, 0x1680], // Ogham space mark
  [0x2000, 0x200a], // en quad to hair space
  [0x202f, 0x202f], // narrow no-break space
  [0x205f, 0x205f], // medium mathematical space
  [0x3000, 0x3000], // ideographic space
];

// The dash variants.
const DASHES: ReadonlyArray<readonly [number, number]> = [
  [0x2010, 0x2015], // hyphen, non-breaking hyphen, figure dash, en dash, em dash, horizontal bar
  [0x2212, 0x2212], // minus sign
  [0xfe58, 0xfe58], // small em dash
  [0xfe63, 0xfe63], // small hyphen-minus
  [0xff0d, 0xff0d], // fullwidth hyphen-minus
];

function inRanges(
  code: number,
  ranges: ReadonlyArray<readonly [number, number]>,
): boolean {
  return ranges.some(([first, last]) => code >= first && code <= last);
}

function mapped(c: string, anySpace: boolean): string {
  const code = c.charCodeAt(0);
  if (code === 0x20 || (anySpace && inRanges(code, SPACES))) return " ";
  return inRanges(code, DASHES) ? "-" : c;
}

// Printable ASCII, no space at either end and no two in a row: nothing to remove.
function isTidy(text: string): boolean {
  if (text.startsWith(" ") || text.endsWith(" ")) return false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) return false;
    if (code === 0x20 && text.charCodeAt(i - 1) === 0x20) return false;
  }
  return true;
}

/** `text` with its noise removed; by code unit, as the Kotlin reads a `Char`. */
export function tidy(text: string, anySpace = true): string {
  if (isTidy(text)) return text;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = mapped(text[i], anySpace);
    if (c !== " " || (out.length > 0 && out[out.length - 1] !== " ")) out += c;
  }
  let end = out.length;
  while (end > 0 && out.charCodeAt(end - 1) === 0x20) end--;
  return out.slice(0, end);
}
