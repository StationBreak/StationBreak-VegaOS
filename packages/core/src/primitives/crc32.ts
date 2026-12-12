// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// CRC-32 (the zlib/PNG polynomial, 0xEDB88320), written out: neither Hermes nor the Vega packages this app uses give one
// (docs/spikes/crc32.md). It guards a stored file against a flipped digit (the days file, `persistedDays.ts`) and is the
// PNG chunk checksum of the static-noise tiles. Not a security check.

let table: Uint32Array | null = null;

function tableOf(): Uint32Array {
  if (table === null) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  return table;
}

/**
 * The CRC-32 of what `crc` (the CRC of everything before; 0 to start) was made of, followed by `data`. A string is taken
 * as its UTF-16 code units, each as one byte when it is below 256 and as two (low, then high) when it is not, so
 * for ASCII text (all the days file holds) it is the CRC-32 of its bytes.
 */
export function crc32Update(crc: number, data: Uint8Array | string): number {
  const t = tableOf();
  let c = ~crc >>> 0;
  if (typeof data === "string") {
    for (let i = 0; i < data.length; i++) {
      const unit = data.charCodeAt(i);
      c = t[(c ^ unit) & 0xff] ^ (c >>> 8);
      if (unit > 0xff) c = t[(c ^ (unit >>> 8)) & 0xff] ^ (c >>> 8);
    }
  } else {
    for (let i = 0; i < data.length; i++) {
      c = t[(c ^ data[i]) & 0xff] ^ (c >>> 8);
    }
  }
  return ~c >>> 0;
}

/** The CRC-32 of `data`. */
export function crc32(data: Uint8Array | string): number {
  return crc32Update(0, data);
}
