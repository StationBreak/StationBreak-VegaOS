// The scale the guide family is drawn at: sizes are written for a 1920-wide screen and scaled by the real width.

export const DESIGN_WIDTH = 1920;

/** `px` design pixels at a screen `width` wide. */
export function scaleFor(width: number): (px: number) => number {
  return (px) => Math.round((px * width) / DESIGN_WIDTH);
}
