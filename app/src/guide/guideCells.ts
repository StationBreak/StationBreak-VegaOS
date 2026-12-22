// A cell's place on the grid, as Fire's `CellPlace` (feature/guide/.../ui/GuideCells.kt, v1.0.0). Pure.

/** Fire's `MinCellWidth` (20 dp, 40 design pixels): a 3-minute cell can still be seen. */
export const MIN_CELL_WIDTH = 40;
/** Fire's `CompactBelow` (48 dp, 96 design pixels): a cell narrower than this shows no label and is not a focus stop for a break. */
export const COMPACT_BELOW = 96;
/** The gap left between neighbouring cells, which is their divider. */
const CELL_GAP = 6;

export interface CellBox {
  readonly left: number;
  /** The drawn width: the cell's width in view less the gap, never under `MIN_CELL_WIDTH`. */
  readonly width: number;
  /** Too narrow for a label (the cell is its fill and nothing else). */
  readonly compact: boolean;
}

/** How far into the grid `ms` is: the one time-to-x rule of the cells, the clock strip's ticks and the now line. */
export function timeX(
  ms: number,
  viewportStartMs: number,
  spanMs: number,
  gridWidth: number,
): number {
  return ((ms - viewportStartMs) / spanMs) * gridWidth;
}

/** Where a cell from `startMs` to `endMs` stands in a viewport of `spanMs` from `viewportStartMs`, `gridWidth` wide; `s` scales design pixels. */
export function cellBox(
  startMs: number,
  endMs: number,
  viewportStartMs: number,
  spanMs: number,
  gridWidth: number,
  s: (px: number) => number,
): CellBox {
  const from = Math.max(startMs, viewportStartMs);
  const to = Math.min(endMs, viewportStartMs + spanMs);
  const inView = timeX(to, from, spanMs, gridWidth) - s(CELL_GAP);
  return {
    left: timeX(from, viewportStartMs, spanMs, gridWidth),
    width: Math.max(inView, s(MIN_CELL_WIDTH)),
    compact: inView < s(COMPACT_BELOW),
  };
}
