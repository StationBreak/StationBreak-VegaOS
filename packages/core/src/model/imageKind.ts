// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

const startsWith = (bytes: Uint8Array, offset: number, text: string): boolean =>
  bytes.length >= offset + text.length &&
  [...text].every((c, i) => bytes[offset + i] === c.charCodeAt(0));

/**
 * The media type of `bytes` by their first bytes: PNG, JPEG, WebP or GIF, else null. Image bytes are the server's and untrusted, so the
 * adapter hands none on, and the app draws none, that start as anything else.
 */
export function imageMimeOf(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x89 && startsWith(bytes, 1, "PNG")) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (startsWith(bytes, 0, "GIF8")) return "image/gif";
  if (startsWith(bytes, 0, "RIFF") && startsWith(bytes, 8, "WEBP")) {
    return "image/webp";
  }
  return null;
}

/** A picture's size in pixels, as its own header states it. */
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

/**
 * The size `bytes` state in the header of a PNG, JPEG, WebP or GIF, else null. Read from the bytes because the platform's image view cannot be
 * asked: Vega reports the size it decoded to fit the view, not the picture's own. The bytes are untrusted: every read is inside them, and a
 * header that states no size is null.
 */
export function imageSizeOf(bytes: Uint8Array): ImageSize | null {
  const mime = imageMimeOf(bytes);
  if (mime === null) return null;
  const size =
    mime === "image/png"
      ? pngSize(bytes)
      : mime === "image/gif"
        ? sizeAt(bytes, 6, (at) => [le(bytes, at, 2), le(bytes, at + 2, 2)], 4)
        : mime === "image/webp"
          ? webpSize(bytes)
          : jpegSize(bytes);
  return size !== null && size.width > 0 && size.height > 0 ? size : null;
}

const be = (bytes: Uint8Array, at: number, length: number): number =>
  bytes.subarray(at, at + length).reduce((n, b) => n * 256 + b, 0);
const le = (bytes: Uint8Array, at: number, length: number): number =>
  bytes.subarray(at, at + length).reduceRight((n, b) => n * 256 + b, 0);

function sizeAt(
  bytes: Uint8Array,
  at: number,
  read: (at: number) => readonly [number, number],
  length: number,
): ImageSize | null {
  if (bytes.length < at + length) return null;
  const [width, height] = read(at);
  return { width, height };
}

// The first chunk is IHDR: width then height, four bytes each.
const pngSize = (bytes: Uint8Array): ImageSize | null =>
  startsWith(bytes, 12, "IHDR")
    ? sizeAt(bytes, 16, (at) => [be(bytes, at, 4), be(bytes, at + 4, 4)], 8)
    : null;

// The extended, lossless and lossy forms of WebP each state the size in their own way.
function webpSize(bytes: Uint8Array): ImageSize | null {
  if (startsWith(bytes, 12, "VP8X")) {
    return sizeAt(
      bytes,
      24,
      (at) => [le(bytes, at, 3) + 1, le(bytes, at + 3, 3) + 1],
      6,
    );
  }
  if (startsWith(bytes, 12, "VP8L")) {
    return sizeAt(
      bytes,
      21,
      (at) => {
        const bits = le(bytes, at, 4);
        return [(bits % 0x4000) + 1, (Math.floor(bits / 0x4000) % 0x4000) + 1];
      },
      4,
    );
  }
  if (!startsWith(bytes, 12, "VP8 ")) return null;
  return sizeAt(
    bytes,
    26,
    (at) => [le(bytes, at, 2) % 0x4000, le(bytes, at + 2, 2) % 0x4000],
    4,
  );
}

// Segment by segment to the first start-of-frame marker (C0 to CF, but not the tables C4, C8 and CC): height then width.
function jpegSize(bytes: Uint8Array): ImageSize | null {
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      return sizeAt(
        bytes,
        at + 5,
        (p) => [be(bytes, p + 2, 2), be(bytes, p, 2)],
        4,
      );
    }
    at += 2 + be(bytes, at + 2, 2);
  }
  return null;
}
