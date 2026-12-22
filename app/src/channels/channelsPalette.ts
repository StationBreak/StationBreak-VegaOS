import { useGuideColors } from "../layout/GuideThemeContext";
import type { GuideColors } from "../layout/guideTheme";

// The colours the Channels screen draws with, from the viewer's palette (Fire's GuideColors roles). The screen is opaque (the page), the
// question panel over it is the sheet, a row is a card, and the focus is a ring round the card in the focus colour (Fire's `panelFocus`:
// the panel's ring is the focus fill), the text unchanged.

export interface ChannelsPalette {
  readonly scrim: string;
  readonly panel: string;
  readonly row: string;
  /** The ring round the focus: a shape, not only a colour. */
  readonly ring: string;
  readonly noRing: string;
  readonly text: string;
  readonly dim: string;
  /** The accents of the number bands (the stripe on a row). */
  readonly band: GuideColors["band"];
  /** The 1 dp rule above a group's flag (Fire `sheetLine`, the sheet's line). */
  readonly line: string;
}

function build(c: GuideColors): ChannelsPalette {
  return {
    scrim: c.page,
    panel: c.sheet,
    row: c.card,
    ring: c.focusFill,
    noRing: "transparent",
    text: c.textPrimary,
    dim: c.textSecondary,
    band: c.band,
    line: c.sheetEdge,
  };
}

const cache = new WeakMap<GuideColors, ChannelsPalette>();

/** The Channels screen's colours for a palette: ONE object per palette, shared by every row and every style sheet. */
export function paletteFor(colors: GuideColors): ChannelsPalette {
  let palette = cache.get(colors);
  if (palette === undefined) {
    palette = build(colors);
    cache.set(colors, palette);
  }
  return palette;
}

/** The Channels screen's colours under the viewer's palette. */
export function useChannelsPalette(): ChannelsPalette {
  return paletteFor(useGuideColors());
}
