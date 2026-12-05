import type { Insets } from "../layout/screenFit";

// The guide's vertical paddings under the viewer's screen fit. The menu row now starts at the fit's top margin and the grid ends at its bottom
// margin, which grows the stack (menu row, details, grid) on a Safe screen. What the stack grows by is taken back out of the gaps between its
// three parts (the details' top and bottom and the grid's top), shared equally, so the stack is no taller than it was and never negative: the
// guide keeps its five rows and the "x-y of n channels" line on screen. Pure.

export interface GuideVertical {
  readonly menuTop: number;
  readonly detailsTop: number;
  readonly detailsBottom: number;
  readonly gridTop: number;
  readonly gridBottom: number;
}

/** `s` scales design px to the screen; the old paddings were menu top 32 and 24 for each of the three gaps and the grid's bottom. */
export function guideVertical(
  s: (px: number) => number,
  insets: Insets,
): GuideVertical {
  const gap = s(24);
  const owed =
    Math.max(0, insets.top - s(32)) + Math.max(0, insets.bottom - gap);
  const each = Math.min(gap, owed / 3);
  const gapNow = Math.max(0, Math.round(gap - each));
  return {
    menuTop: insets.top,
    detailsTop: gapNow,
    detailsBottom: gapNow,
    gridTop: gapNow,
    gridBottom: insets.bottom,
  };
}
