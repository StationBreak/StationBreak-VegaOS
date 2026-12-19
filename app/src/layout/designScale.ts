// The scale the guide family is drawn at: sizes are written for a 1920-wide screen and scaled by the real width.

export const DESIGN_WIDTH = 1920;

/** `px` design pixels at a screen `width` wide. */
export function scaleFor(width: number): (px: number) => number {
  return (px) => Math.round((px * width) / DESIGN_WIDTH);
}

/** `dp` of Fire's, drawn at its density of 2: two design pixels each, scaled to a screen `width` wide. */
export function dpFor(width: number): (dp: number) => number {
  const s = scaleFor(width);
  return (dp) => s(dp * 2);
}

/** One of Fire's dp in pixels at a screen `width` wide, unrounded: the factor for scaling a whole drawing. */
export const dpUnit = (width: number): number => (2 * width) / DESIGN_WIDTH;
