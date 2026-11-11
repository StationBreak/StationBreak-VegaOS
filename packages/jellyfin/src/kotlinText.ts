// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * What Kotlin calls whitespace, blank and trimmed, written out as code points so the answer is the same on every
 * runtime (and unlike `String.prototype.trim`, which differs: it trims U+FEFF and not U+0085, for one).
 */

/** Kotlin's `Char.isWhitespace`, spelled as `ids.ts` spells it: what "blank" means to Kotlin, never what `trim` means. */
export function isWhitespace(code: number): boolean {
  switch (code) {
    case 0x09:
    case 0x0a:
    case 0x0b:
    case 0x0c:
    case 0x0d:
    case 0x20:
    case 0x1680:
    case 0x205f:
    case 0x3000:
      return true;
    default:
      return (
        (code >= 0x1c && code <= 0x1f) ||
        (code >= 0x2000 && code <= 0x2006) ||
        (code >= 0x2008 && code <= 0x200a) ||
        code === 0x2028 ||
        code === 0x2029
      );
  }
}

/** Kotlin's `CharSequence.isBlank`: true for an empty text and one of whitespace only. */
export function isBlank(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    if (!isWhitespace(text.charCodeAt(index))) return false;
  }
  return true;
}

/** The text without whitespace at either end, as Kotlin's `String.trim()` removes it. */
export function trimWhitespace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && isWhitespace(text.charCodeAt(start))) start++;
  while (end > start && isWhitespace(text.charCodeAt(end - 1))) end--;
  return text.slice(start, end);
}

/** The text without whitespace at the end, as Kotlin's `String.trimEnd()` removes it. */
export function trimEndWhitespace(text: string): string {
  let end = text.length;
  while (end > 0 && isWhitespace(text.charCodeAt(end - 1))) end--;
  return text.slice(0, end);
}
