// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** A picture's size in its own pixels. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

/**
 * The size a PNG, JPEG, WebP or GIF states in its header (Fire reads it with `inJustDecodeBounds`), or null when the bytes are cut off, are
 * none of these, or state no size. The panel sizes the logo's `Image` from this, not from the sizes the platform reports for a `data:` URI.
 */
export function imageSize(bytes: Uint8Array): ImageSize | null {
  const tag = (at: number, text: string): boolean =>
    [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  // `n` bytes at `at`, little- or big-endian; NaN past the end, which no size passes.
  const uint = (at: number, n: number, little: boolean): number => {
    if (at + n > bytes.length) return NaN;
    let value = 0;
    for (let i = 0; i < n; i++) {
      value = value * 256 + bytes[at + (little ? n - 1 - i : i)]!;
    }
    return value;
  };
  const sized = (width: number, height: number): ImageSize | null =>
    width > 0 && height > 0 ? { width, height } : null;

  if (bytes[0] === 0x89 && tag(1, "PNG") && tag(12, "IHDR")) {
    return sized(uint(16, 4, false), uint(20, 4, false));
  }
  if (tag(0, "GIF8")) return sized(uint(6, 2, true), uint(8, 2, true));
  if (tag(0, "RIFF") && tag(8, "WEBP")) {
    if (tag(12, "VP8X")) {
      return sized(uint(24, 3, true) + 1, uint(27, 3, true) + 1);
    }
    if (tag(12, "VP8L") && bytes[20] === 0x2f) {
      const bits = uint(21, 4, true);
      return sized(
        (bits % 0x4000) + 1,
        (Math.floor(bits / 0x4000) % 0x4000) + 1,
      );
    }
    if (tag(12, "VP8 ") && tag(23, "\x9d\x01\x2a")) {
      return sized(uint(26, 2, true) % 0x4000, uint(28, 2, true) % 0x4000);
    }
    return null;
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  // JPEG: step over the segments to the frame header (SOF0 to SOF15, less the three that are tables).
  let at = 2;
  while (at + 1 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1;
    } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2;
    } else if (marker === 0xd9 || marker === 0xda) {
      return null;
    } else if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      return sized(uint(at + 7, 2, false), uint(at + 5, 2, false));
    } else {
      const length = uint(at + 2, 2, false);
      if (!(length >= 2)) return null;
      at += 2 + length;
    }
  }
  return null;
}
