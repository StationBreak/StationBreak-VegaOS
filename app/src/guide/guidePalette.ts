import { useGuideColors } from "../layout/GuideThemeContext";
import { withAlpha, type GuideColors } from "../layout/guideTheme";

// The colours the guide draws with, taken from the viewer's palette (Fire's GuideColors roles). The guide sits over the live picture, so its
// ground and panels are the palette's page and card, translucent.

export interface GuidePalette {
  /** The grid's ground, over the picture. */
  readonly scrim: string;
  /** The details panel. */
  readonly panel: string;
  /** A programme cell, and a menu item at rest. */
  readonly cell: string;
  /** A break or slate cell: quieter than a programme. */
  readonly cellSlate: string;
  /** The focus fill. */
  readonly focus: string;
  /** Text on the focus fill. */
  readonly focusText: string;
  /** A second line on the focus fill. */
  readonly focusDim: string;
  /** The ring round the focus: the focus fill itself, as on Fire (GuideColors `ring = focusFill`). Tech debt: Amazon asks for a physical change, #500. */
  readonly ring: string;
  readonly noRing: string;
  readonly text: string;
  readonly dim: string;
  /** The rail for now through the grid: the now line colour at Fire's rail alpha (it may cross cells). */
  readonly now: string;
  /** The outline of a cell that is not focused. */
  readonly line: string;
  /** A cell's progress line behind the part done, at rest and on the focus fill (Fire `FOCUSED_TRACK_ALPHA`). */
  readonly progressTrack: string;
  readonly focusTrack: string;
}

const SCRIM_ALPHA = 0.82;
const PANEL_ALPHA = 0.9;
const SLATE_ALPHA = 0.5;

function build(c: GuideColors): GuidePalette {
  return {
    scrim: withAlpha(c.page, SCRIM_ALPHA),
    panel: withAlpha(c.card, PANEL_ALPHA),
    cell: c.card,
    cellSlate: withAlpha(c.card, SLATE_ALPHA),
    focus: c.focusFill,
    focusText: c.focusText,
    focusDim: withAlpha(c.focusText, c.focusSecondaryAlpha),
    ring: c.focusFill,
    noRing: "transparent",
    text: c.textPrimary,
    dim: c.textSecondary,
    now: withAlpha(c.nowLine, c.nowRailAlpha),
    line: c.line,
    progressTrack: c.progressTrack,
    focusTrack: withAlpha(c.focusText, 0.2),
  };
}

const cache = new WeakMap<GuideColors, GuidePalette>();

/** The guide's colours for a palette: ONE object per palette, shared by every cell and every style sheet. */
export function paletteFor(colors: GuideColors): GuidePalette {
  let palette = cache.get(colors);
  if (palette === undefined) {
    palette = build(colors);
    cache.set(colors, palette);
  }
  return palette;
}

/** The guide's colours under the viewer's palette. */
export function useGuidePalette(): GuidePalette {
  return paletteFor(useGuideColors());
}
