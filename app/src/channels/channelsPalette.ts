import { useGuideColors } from "../layout/GuideThemeContext";
import { GUIDE_COLORS, type GuideColors } from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";

// The colours the Channels screen draws with, from The set (Fire's `ChannelsPalette`, over `SetColors`), by the viewer's Appearance. The screen
// and its question panel are on the chassis, a row has no fill, and the focus is an amber ring round it, the text unchanged. The number bands'
// accents are still the viewer palette's, as on Fire: they are shapes, never text.

export interface ChannelsPalette {
  readonly scrim: string;
  /** The ring round the focus: a shape, not only a colour. */
  readonly ring: string;
  readonly noRing: string;
  readonly text: string;
  readonly dim: string;
  /** The accents of the number bands (the stripe on a row). */
  readonly band: GuideColors["band"];
  /** The 1 dp rule above a group's flag (Fire `sheetLine`). */
  readonly line: string;
}

function build(c: GuideColors): ChannelsPalette {
  const set = SET_COLORS[c === GUIDE_COLORS.light ? "light" : "dark"];
  return {
    scrim: set.chassis,
    ring: set.focusAmber,
    noRing: "transparent",
    text: set.textPrimary,
    dim: set.textSecondary,
    band: c.band,
    line: set.seam,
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
