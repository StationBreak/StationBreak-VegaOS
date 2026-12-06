/* eslint-disable no-bitwise -- a checksum, a seeded generator and a PNG are bitwise by definition. */
import { base64FromBytes } from "../keystore/blobCodec";

// The static for the channel change, made on the spot: a few small noise tiles as PNG data URIs, no asset (the Fire app's `StanNoise`: 6 tiles
// of 48 x 45, grey from 40 to 240, a touch warm, seeded so the same pixels come out every time). Pure.

export const TILE_COUNT = 6;
export const TILE_WIDTH = 48;
export const TILE_HEIGHT = 45;
const SEED = 0x57a4;
const FLOOR = 40;
const SPAN = 200;
const GREEN = 0.97;
const BLUE = 0.9;

// mulberry32: a small seeded generator, so a tile is the same pixels on every run and device.
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The RGB bytes of tile `index`, row by row (3 bytes a pixel). */
export function tilePixels(index: number): Uint8Array {
  const next = random(SEED + index);
  const out = new Uint8Array(TILE_WIDTH * TILE_HEIGHT * 3);
  for (let p = 0; p < TILE_WIDTH * TILE_HEIGHT; p++) {
    const v = FLOOR + next() * SPAN;
    out[p * 3] = Math.round(v);
    out[p * 3 + 1] = Math.round(v * GREEN);
    out[p * 3 + 2] = Math.round(v * BLUE);
  }
  return out;
}

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (crcTable === null) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (const x of bytes) {
    a = (a + x) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

const be32 = (n: number): number[] => [
  (n >>> 24) & 0xff,
  (n >>> 16) & 0xff,
  (n >>> 8) & 0xff,
  n & 0xff,
];

function chunk(type: string, data: Uint8Array): number[] {
  const body = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) body[i] = type.charCodeAt(i);
  body.set(data, 4);
  return [...be32(data.length), ...body, ...be32(crc32(body))];
}

/** The largest data one stored (uncompressed) zlib block can hold: its length is two bytes. */
export const STORED_BLOCK_MAX = 0xffff;

/** `raw` as a zlib stream of ONE stored block (a header, the block, the Adler-32): a decoder inflates it back to `raw`. */
export function zlibStored(raw: Uint8Array): Uint8Array {
  const length = raw.length;
  if (length > STORED_BLOCK_MAX) {
    throw new RangeError(
      `${length} bytes do not fit one stored zlib block (at most ${STORED_BLOCK_MAX})`,
    );
  }
  const zlib = new Uint8Array(2 + 5 + length + 4);
  zlib.set([
    0x78,
    0x01,
    0x01,
    length & 0xff,
    length >>> 8,
    ~length & 0xff,
    (~length >>> 8) & 0xff,
  ]);
  zlib.set(raw, 7);
  zlib.set(be32(adler32(raw)), 7 + length);
  return zlib;
}

/** Tile `index` as a PNG: 8-bit RGB, the pixels in one stored (uncompressed) zlib block. */
export function tilePng(index: number): Uint8Array {
  const pixels = tilePixels(index);
  const row = TILE_WIDTH * 3;
  const raw = new Uint8Array(TILE_HEIGHT * (row + 1));
  for (let y = 0; y < TILE_HEIGHT; y++) {
    raw.set(pixels.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  }
  const zlib = zlibStored(raw);
  const header = new Uint8Array([
    ...be32(TILE_WIDTH),
    ...be32(TILE_HEIGHT),
    8,
    2,
    0,
    0,
    0,
  ]);
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk("IHDR", header),
    ...chunk("IDAT", zlib),
    ...chunk("IEND", new Uint8Array(0)),
  ]);
}

let uris: string[] | null = null;
/** The six tiles as `data:image/png;base64,...`, built once per process. */
export function tileUris(): readonly string[] {
  if (uris === null) {
    uris = Array.from(
      { length: TILE_COUNT },
      (_, i) => `data:image/png;base64,${base64FromBytes(tilePng(i))}`,
    );
  }
  return uris;
}
