/* eslint-disable no-bitwise -- the test reads a PNG's checksums, which are bitwise by definition. */
import { inflateSync } from "zlib";
import {
  TILE_COUNT,
  TILE_HEIGHT,
  TILE_WIDTH,
  tilePixels,
  STORED_BLOCK_MAX,
  tilePng,
  tileUris,
  zlibStored,
} from "./staticNoiseTiles";

// The static is made on the spot (no asset): six seeded 48 x 45 tiles as PNGs. The PNG is checked the way a decoder would: its signature, its
// chunk CRCs, its zlib stream and its pixels.

// The generator's first four pixels of tile 0 (seeded, so these never change).
const GOLDEN_FIRST_PIXELS = [
  138, 134, 124, 200, 194, 180, 164, 159, 148, 94, 92, 85,
];

const be32 = (b: Uint8Array, at: number) =>
  ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of bytes) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunks(png: Uint8Array) {
  const out: { type: string; data: Uint8Array; crcOk: boolean }[] = [];
  let at = 8;
  while (at < png.length) {
    const length = be32(png, at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + length);
    const crc = be32(png, at + 8 + length);
    out.push({
      type,
      data,
      crcOk: crc === crc32(png.subarray(at + 4, at + 8 + length)),
    });
    at += 12 + length;
  }
  return out;
}

describe("the static noise tiles", () => {
  it("is six 48 x 45 tiles, grey from 40 to 240 and a touch warm, the same pixels every time and different tiles from one another", () => {
    expect([TILE_COUNT, TILE_WIDTH, TILE_HEIGHT]).toEqual([6, 48, 45]);
    const first = tilePixels(0);
    expect(first).toHaveLength(48 * 45 * 3);
    expect(tilePixels(0)).toEqual(first);
    for (let p = 0; p < first.length; p += 3) {
      expect(first[p]).toBeGreaterThanOrEqual(40);
      expect(first[p]).toBeLessThanOrEqual(240);
      // Green is 97% and blue 90% of red (a touch warm), to a rounding.
      expect(Math.abs(first[p + 1] - first[p] * 0.97)).toBeLessThanOrEqual(1);
      expect(Math.abs(first[p + 2] - first[p] * 0.9)).toBeLessThanOrEqual(1);
    }
    expect(tilePixels(1)).not.toEqual(first);
  });

  it("makes a valid PNG: signature, header, chunk checksums, a zlib stream that inflates to exactly the pixels, and the end chunk", () => {
    for (let i = 0; i < TILE_COUNT; i++) {
      const png = tilePng(i);
      expect([...png.subarray(0, 8)]).toEqual([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]);
      const parts = chunks(png);
      expect(parts.map((c) => c.type)).toEqual(["IHDR", "IDAT", "IEND"]);
      expect(parts.every((c) => c.crcOk)).toBe(true);
      const header = parts[0].data;
      expect([be32(header, 0), be32(header, 4), header[8], header[9]]).toEqual([
        48, 45, 8, 2,
      ]);
      const raw = inflateSync(parts[1].data);
      expect(raw).toHaveLength(45 * (1 + 48 * 3));
      const pixels = tilePixels(i);
      for (let y = 0; y < 45; y++) {
        expect(raw[y * 145]).toBe(0);
        expect([...raw.subarray(y * 145 + 1, (y + 1) * 145)]).toEqual([
          ...pixels.subarray(y * 144, (y + 1) * 144),
        ]);
      }
    }
  });

  it("gives six data URIs, built once", () => {
    const uris = tileUris();
    expect(uris).toHaveLength(6);
    for (const uri of uris) expect(uri).toMatch(/^data:image\/png;base64,/);
    expect(tileUris()).toBe(uris);
    expect(new Set(uris).size).toBe(6);
  });

  it("is a golden: the first bytes of tile 0 do not change (a new generator or palette is a deliberate change)", () => {
    // [r, g, b] of the first four pixels of tile 0: red from the seed, green 97% and blue 90% of it.
    expect([...tilePixels(0).subarray(0, 12)]).toEqual(GOLDEN_FIRST_PIXELS);
  });

  it("spreads over its range: grey from 40 to 240, near both ends and about the middle on average, in every tile", () => {
    for (let i = 0; i < TILE_COUNT; i++) {
      const reds: number[] = [];
      const pixels = tilePixels(i);
      for (let p = 0; p < pixels.length; p += 3) reds.push(pixels[p]);
      expect(Math.min(...reds)).toBeLessThan(60);
      expect(Math.max(...reds)).toBeGreaterThan(220);
      const mean = reds.reduce((a, b) => a + b, 0) / reds.length;
      expect(mean).toBeGreaterThan(125);
      expect(mean).toBeLessThan(155);
    }
  });

  it("refuses data that would not fit one stored zlib block (its length is two bytes), and takes the largest that does", () => {
    expect(() => zlibStored(new Uint8Array(STORED_BLOCK_MAX + 1))).toThrow(
      RangeError,
    );
    const largest = new Uint8Array(STORED_BLOCK_MAX);
    expect(inflateSync(zlibStored(largest))).toHaveLength(STORED_BLOCK_MAX);
    // The tiles are well inside the limit.
    expect(TILE_HEIGHT * (TILE_WIDTH * 3 + 1)).toBeLessThanOrEqual(
      STORED_BLOCK_MAX,
    );
  });
});
