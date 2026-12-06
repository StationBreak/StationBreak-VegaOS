import { useGuideColors } from "../layout/GuideThemeContext";
import type { GuideColors } from "../layout/guideTheme";

// The colours the Channels screen draws with, from the viewer's palette (Fire's GuideColors roles). The screen is opaque (the page), the
// question panel over it is the sheet, a row is a card, the focus is the focus fill with the focus text on it and a ring round it.

export interface ChannelsPalette {
  readonly scrim: string;
  readonly panel: string;
  readonly row: string;
  readonly focus: string;
  /** The ring round the focus: a shape, not only a colour. */
  readonly ring: string;
  readonly noRing: string;
  readonly text: string;
  readonly dim: string;
  /** The ink on the focus colour. */
  readonly onFocus: string;
}

function build(c: GuideColors): ChannelsPalette {
  return {
    scrim: c.page,
    panel: c.sheet,
    row: c.card,
    focus: c.focusFill,
    ring: c.textPrimary,
    noRing: "transparent",
    text: c.textPrimary,
    dim: c.textSecondary,
    onFocus: c.focusText,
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
