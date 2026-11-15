// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * `bytes` as text, or null when they are not well-formed UTF-8 (overlong forms, surrogates, code points past U+10FFFF,
 * stray or missing continuation bytes). Written out rather than `new TextDecoder("utf-8", { fatal: true })`: on a Fire
 * TV stick (Vega OS 2.0, Hermes) that call failed, so every password sign-in was refused before anything was sent (the
 * fatal mode: a plain `new TextDecoder()`, as fetchTransport uses for response bodies, worked there, since the probe
 * read its answer). A
 * leading byte-order mark is kept as a character, as `ignoreBOM: true` did.
 */
export function decodeUtf8Strict(bytes: Uint8Array): string | null {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const c = bytes[i];
    if (c < 0x80) {
      out += String.fromCharCode(c);
      i += 1;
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
