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
