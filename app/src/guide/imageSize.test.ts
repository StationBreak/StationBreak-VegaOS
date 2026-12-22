// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { imageSize } from "./imageSize";

// The pixel size each logo format states in its own header. Synthetic bytes.

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [...be16(n >>> 16), ...be16(n)];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le24 = (n: number) => [...le16(n), (n >> 16) & 255];
const size = (bytes: number[]) => imageSize(Uint8Array.from(bytes));
const riff = (chunk: string, body: number[]) => [
  ...ascii("RIFF"),
  0,
  0,
  0,
  0,
  ...ascii("WEBP"),
  ...ascii(chunk),
  0,
  0,
  0,
  0,
  ...body,
];

const PNG = [
  0x89,
  ...ascii("PNG"),
  13,
  10,
  26,
  10,
  ...be32(13),
  ...ascii("IHDR"),
  ...be32(500),
  ...be32(192),
];
// SOI, an APP0 segment to step over, a fill byte, then a progressive SOF2.
const JPEG = [
  0xff,
  0xd8,
  0xff,
  0xe0,
  ...be16(4),
  1,
  2,
  0xff,
  0xff,
  0xc2,
  ...be16(11),
  8,
  ...be16(192),
  ...be16(500),
  1,
  1,
  0x11,
  0,
];

describe("imageSize", () => {
  test.each([
    ["PNG", PNG],
    ["JPEG", JPEG],
    ["GIF", [...ascii("GIF89a"), ...le16(500), ...le16(192)]],
    [
      "WebP lossy",
      riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(500), ...le16(192)]),
    ],
    [
      "WebP lossless",
      riff("VP8L", [0x2f, ...le16(499 | ((191 & 3) << 14)), ...le16(191 >> 2)]),
    ],
    ["WebP extended", riff("VP8X", [0, 0, 0, 0, ...le24(499), ...le24(191)])],
  ])("reads %s, and nothing from a cut-off one", (_name, bytes) => {
    expect(size(bytes)).toEqual({ width: 500, height: 192 });
    // Every prefix short of the size fields is refused, never misread.
    for (let n = 0; n < bytes.length - 4; n++) {
      expect(size(bytes.slice(0, n))).toBeNull();
    }
  });

  // SOI, then `ahead`, then a baseline SOF0 stating 500 by 192.
  const jpeg = (ahead: number[]) => [
    0xff,
    0xd8,
    ...ahead,
    0xff,
    0xc0,
    ...be16(11),
    8,
    ...be16(192),
    ...be16(500),
    1,
    1,
    0x11,
    0,
  ];

  test.each([0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7])(
    "steps over the standalone JPEG marker %i, which has no length",
    (marker) => {
      expect(size(jpeg([0xff, marker]))).toEqual({ width: 500, height: 192 });
    },
  );

  test.each([0xc4, 0xc8, 0xcc])(
    "skips the JPEG segment %i ahead of the frame, not reading it as one",
    (marker) => {
      // A body that would read as 7 by 9 if taken for a frame header.
      const table = [0xff, marker, ...be16(7), 8, ...be16(9), ...be16(7)];
      expect(size(jpeg(table))).toEqual({ width: 500, height: 192 });
    },
  );

  test.each([0, 1, 0xffff])("refuses a JPEG segment of length %i", (length) => {
    expect(size(jpeg([0xff, 0xe0, ...be16(length)]))).toBeNull();
  });

  test("refuses what is no image, a JPEG with no frame, and a zero size", () => {
    expect(size(ascii("<html></html>"))).toBeNull();
    expect(size([0xff, 0xd8, 0xff, 0xda, ...be16(2), 0, 0, 0, 0])).toBeNull();
    expect(size([...ascii("GIF89a"), ...le16(0), ...le16(192)])).toBeNull();
  });
});
