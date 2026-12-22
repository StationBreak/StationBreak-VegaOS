// A cell's place on the grid and its second line, as Fire's `CellPlace` (feature/guide/.../ui/GuideCells.kt, v1.0.0). Pure.

import type { ProgramInfo } from "./guideModel";

/** Fire's `MinCellWidth` (20 dp, 40 design pixels): a 3-minute cell can still be seen. */
export const MIN_CELL_WIDTH = 40;
/** Fire's `CompactBelow` (48 dp, 96 design pixels): a cell narrower than this shows no label and is not a focus stop for a break. */
export const COMPACT_BELOW = 96;
/** Fire's `CellInset` (0.5 dp), on every side of a cell. */
export const CELL_INSET = 1;
/** What parts two cells, across and down: their divider (Fire's 1 dp). */
export const CELL_GAP = 2 * CELL_INSET;
/** Fire's `GuideCardRadius` (2 dp). */
export const CELL_RADIUS = 4;
/** Fire's `ChevronInset` (6 dp): from the viewport's edge to a chevron's tip. */
export const CHEVRON_INSET = 12;

export interface CellBox {
  readonly left: number;
  /** The drawn width: the cell's width in view, never under `MIN_CELL_WIDTH`, less the inset at each side. */
  readonly width: number;
  /** Too narrow for a label (the cell is its fill and nothing else). */
  readonly compact: boolean;
}

/** Fire's `EpisodeFrom` (110 dp): a narrower cell has no second line. */
const SECOND_LINE_FROM = 220;
/** The two lines' sizes, Fire's 13 sp and 11 sp. */
export const TITLE_FONT = 26;
export const SECOND_LINE_FONT = 22;

/** Fire's `TextStart` and `TextEnd` (12 dp): from a cell's edge to its text. */
export const TEXT_INSET = 24;
/** Fire's `ChevronRoom` (14 dp): what a title keeps clear at an edge with a chevron. */
export const CHEVRON_ROOM = 28;

/** A grid row. */
export const ROW_HEIGHT = 88;

/** Whether both lines, budgeted at 1.2 times their size at `fontScale` (Fire's `twoLinesFit`), fit inside a cell. */
export function twoLinesFit(fontScale: number): boolean {
  const inner = ROW_HEIGHT - CELL_GAP;
  return (TITLE_FONT + SECOND_LINE_FONT) * fontScale * 1.2 <= inner;
}

/**
 * "S1 E19" (or "E19") under an episode's title, else null (Fire's `secondLineOf`). `length` is the cell's whole width
 * from the grid's start, not the part the page shows.
 */
export function secondLineOf(
  info: ProgramInfo | null,
  length: number,
  s: (px: number) => number,
): string | null {
  if (info?.kind !== "Episode" || length < s(SECOND_LINE_FROM)) return null;
  const { seasonNumber: season, episodeNumber: episode } = info;
  if (typeof episode !== "number") return null;
  return typeof season === "number" ? `S${season} E${episode}` : `E${episode}`;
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
  const inView = timeX(to, from, spanMs, gridWidth);
  return {
    left: timeX(from, viewportStartMs, spanMs, gridWidth) + s(CELL_INSET),
    width: Math.max(inView, s(MIN_CELL_WIDTH)) - s(CELL_GAP),
    compact: inView < s(COMPACT_BELOW),
  };
}
