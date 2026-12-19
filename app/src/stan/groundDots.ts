// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { base64FromBytes } from "../keystore/blobCodec";
import { encodePng } from "../live/staticNoiseTiles";

// The halftone of the ground (Fire `StanGround.dots`): a 12 x 12 tile with a dot of radius 1.6 in its middle, in cream at 4.5%, repeated over a lattice
// turned 30 degrees. Vega's react-native-svg has no Pattern, so the tile is a small PNG made on the spot and repeated by an Image. Pure.

/** The dot's size in stage units, and how strong it shows (Fire `DOT_TILE`, the radius and the alpha of `dots`). */
export const DOT = { tile: 12, radius: 1.6, alpha: 0.045 } as const;
const SAMPLES = 4;

/** RGBA pixels of the tile at `size` pixels a side (`size / 12` pixels to a stage unit), the dot's edge smoothed by 4 x 4 samples a pixel. */
export function dotPixels(
  size: number,
  rgb: readonly [number, number, number],
): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const mid = size / 2;
  const radius = (DOT.radius * size) / DOT.tile;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inside = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const dx = x + (sx + 0.5) / SAMPLES - mid;
          const dy = y + (sy + 0.5) / SAMPLES - mid;
          if (dx * dx + dy * dy <= radius * radius) inside++;
        }
      }
      const at = (y * size + x) * 4;
      out.set(rgb, at);
      out[at + 3] = Math.round(
        (inside / (SAMPLES * SAMPLES)) * DOT.alpha * 255,
      );
    }
  }
  return out;
}

/** The tile as a `data:image/png;base64,...` URI. */
export const dotTileUri = (
  size: number,
  rgb: readonly [number, number, number],
): string =>
  `data:image/png;base64,${base64FromBytes(encodePng(size, size, 4, dotPixels(size, rgb)))}`;
