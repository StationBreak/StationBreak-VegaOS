// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** What share of the panel's width a logo may take (Fire `LOGO_MAX_WIDTH_FRACTION`). */
export const LOGO_MAX_WIDTH_FRACTION = 0.7;

/**
 * The size to draw a logo of `natural` pixels at (Fire `LogoTitle`): scaled down to fit the block, never up, and kept in proportion. The block is
 * `blockHeight` tall and `LOGO_MAX_WIDTH_FRACTION` of `panelWidth` wide, the plate's `padding` (0 with none) counted inside it on each side. Null for
 * an image with no size, or no room.
 */
export function logoBox(
  natural: { readonly width: number; readonly height: number },
  panelWidth: number,
  blockHeight: number,
  padding: number,
): { readonly width: number; readonly height: number } | null {
  const room = panelWidth * LOGO_MAX_WIDTH_FRACTION - padding * 2;
  const tall = blockHeight - padding * 2;
  if (!(natural.width > 0 && natural.height > 0 && room > 0 && tall > 0)) {
    return null;
  }
  const scale = Math.min(1, room / natural.width, tall / natural.height);
  return { width: natural.width * scale, height: natural.height * scale };
}
