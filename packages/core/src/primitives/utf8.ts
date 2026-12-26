// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { runSync, type Steps } from "../engine/stepping";

/**
 * Bytes decoded between two yields of `decodeUtf8StrictSteps`. The loop is a few operations a byte, and a megabyte of it is
 * seconds on a slow stick (#462), so a paced caller must be able to pause inside it. A count of bytes, not of time: where the
 * yields fall is the same on every run.
 */
export const UTF8_STEP_BYTES = 16_384;

// The most ASCII bytes turned into text by one call: the call passes each byte as an argument, so it has a bound.
const ASCII_RUN = 4_096;

/**
 * `bytes` as text, or null when they are not well-formed UTF-8 (overlong forms, surrogates, code points past U+10FFFF,
 * stray or missing continuation bytes). Written out rather than `new TextDecoder("utf-8", { fatal: true })`: on a Fire
 * TV stick (Vega OS 2.0, Hermes) that call failed, so every password sign-in was refused before anything was sent (the
 * fatal mode: a plain `new TextDecoder()`, as fetchTransport uses for response bodies, worked there, since the probe
 * read its answer). A
 * leading byte-order mark is kept as a character, as `ignoreBOM: true` did.
 */
export function decodeUtf8Strict(bytes: Uint8Array): string | null {
  return runSync(decodeUtf8StrictSteps(bytes));
}

/**
 * `decodeUtf8Strict` as steps (see `engine/stepping.ts`): the one algorithm, yielding the label "utf8" about every
 * `UTF8_STEP_BYTES` bytes, so a caller on a thread that must stay responsive can pause inside a big file. Driven to the end
 * it returns exactly what `decodeUtf8Strict` does.
 */
export function* decodeUtf8StrictSteps(
  bytes: Uint8Array,
): Steps<string | null> {
  let out = "";
  let i = 0;
  let next = UTF8_STEP_BYTES;
  // The byte at `i` when a run of ASCII already read it, else -1: each byte is read once.
  let ahead = -1;
  while (i < bytes.length) {
    if (i >= next) {
      next = i + UTF8_STEP_BYTES;
      yield "utf8";
    }
    const c = ahead < 0 ? bytes[i] : ahead;
    ahead = -1;
    if (c < 0x80) {
      // A run of ASCII in one call: a string built one character at a time costs several times more on Hermes (#903).
      const limit = Math.min(bytes.length, i + ASCII_RUN, next);
      let end = i + 1;
      for (; end < limit; end++) {
        const b = bytes[end];
        if (b >= 0x80) {
          ahead = b;
          break;
        }
      }
      out += String.fromCharCode.apply(
        null,
        bytes.subarray(i, end) as unknown as number[],
      );
      i = end;
      continue;
    }
    let more: number;
    let cp: number;
    let min: number;
    if (c >= 0xc2 && c <= 0xdf) {
      more = 1;
      cp = c & 0x1f;
      min = 0x80;
    } else if (c >= 0xe0 && c <= 0xef) {
      more = 2;
      cp = c & 0x0f;
      min = 0x800;
    } else if (c >= 0xf0 && c <= 0xf4) {
      more = 3;
      cp = c & 0x07;
      min = 0x10000;
    } else {
      return null;
    }
    if (i + more >= bytes.length) return null;
    for (let k = 1; k <= more; k++) {
      const d = bytes[i + k];
      if ((d & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (d & 0x3f);
    }
    if (cp < min || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      return null;
    }
    out += String.fromCodePoint(cp);
    i += more + 1;
  }
  return out;
}
