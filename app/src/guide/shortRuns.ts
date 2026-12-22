// Runs of short programmes, as Fire's ShortRuns.kt (feature/guide/.../ui, v1.0.0): consecutive cells of a row that air the same title back
// to back, each with its title cut and no episode line to lose, share one "Title · 12" label. Each cell stays its own focus stop. Pure.

import {
  CELL_INSET,
  cellBox,
  CHEVRON_ROOM,
  secondLineOf,
  TEXT_INSET,
  timeX,
} from "./guideCells";
import type { GuideCell } from "./guideModel";

export interface CellRun {
  /** The run's cells, as indexes in the row. It holds `last - first + 1` programmes of the loaded guide window. */
  readonly first: number;
  readonly last: number;
  readonly title: string;
  readonly startMs: number;
  readonly endMs: number;
}

/** What a cell is matched on: its display title (the series name for an episode). Only a programme has one. */
function runKey(cell: GuideCell): string | null {
  return cell.kind === "programme" && cell.title?.trim() ? cell.title : null;
}

/** Fire's `shortRuns`. `cut` is asked only of cells beside one of the same title. */
export function shortRuns(
  cells: readonly GuideCell[],
  cut: (cell: GuideCell) => boolean,
): CellRun[] {
  const runs: CellRun[] = [];
  let i = 0;
  while (i < cells.length) {
    const key = runKey(cells[i]);
    let end = i;
    while (
      key !== null &&
      end + 1 < cells.length &&
      cells[end + 1].startMs === cells[end].endMs &&
      runKey(cells[end + 1]) === key
    ) {
      end++;
    }
    if (key !== null && end > i) {
      let from = i;
      for (let j = i; j <= end + 1; j++) {
        if (j <= end && cut(cells[j])) continue;
        if (j - from > 1) {
          runs.push({
            first: from,
            last: j - 1,
            title: key,
            startMs: cells[from].startMs,
            endMs: cells[j - 1].endMs,
          });
        }
        from = j + 1;
      }
    }
    i = end + 1;
  }
  return runs;
}

export interface GridView {
  readonly originMs: number;
  readonly spanMs: number;
  readonly gridWidth: number;
  readonly s: (px: number) => number;
}

/**
 * Fire's `runCut`: the title, `titleWidth` wide (null until measured), is cut in the cell's whole width from the grid's start, or the cell
 * is compact and writes none; and there is no "S1 E2" line to lose.
 */
export function runCut(
  cell: GuideCell,
  view: GridView,
  twoLines: boolean,
  titleWidth: number | null,
): boolean {
  const { originMs, spanMs, gridWidth, s } = view;
  const from = Math.max(cell.startMs, originMs);
  const length = timeX(cell.endMs, from, spanMs, gridWidth);
  if (twoLines && secondLineOf(cell.info, length, s) !== null) return false;
  const box = cellBox(from, cell.endMs, from, spanMs, gridWidth, s);
  return (
    box.compact ||
    (titleWidth !== null && titleWidth > box.width - 2 * s(TEXT_INSET))
  );
}

/**
 * Where a run's label is written, in the grid's x (Fire's `RunPlace`): the part of the run in view, or, while one of its cells is focused,
 * the wider side beside that cell (the side after it on a tie), in from each end by the text inset or a chevron's room. Null when the run
 * is out of view. The caller draws nothing where `width` is under what the label needs.
 */
export function runLabelBox(
  run: CellRun,
  cells: readonly GuideCell[],
  focusedIndex: number | null,
  view: GridView & { readonly viewportStartMs: number },
): { readonly left: number; readonly width: number } | null {
  const { originMs, viewportStartMs, spanMs, gridWidth, s } = view;
  const viewportEndMs = viewportStartMs + spanMs;
  if (run.endMs <= viewportStartMs || run.startMs >= viewportEndMs) return null;
  const boxOf = (startMs: number, endMs: number) =>
    cellBox(
      Math.max(startMs, originMs),
      endMs,
      viewportStartMs,
      spanMs,
      gridWidth,
      s,
    );
  // A cell's edges by time, its inset put back (Fire `RunPlace`'s `lefts` and `rights`).
  const edgesOf = ({ left, width }: { left: number; width: number }) => [
    left - s(CELL_INSET),
    left + width + s(CELL_INSET),
  ];
  const span = boxOf(run.startMs, run.endMs);
  const [start, end] = edgesOf(span);
  // The part of the run in view.
  const from = Math.max(start, 0);
  const to = Math.min(end, gridWidth);
  let left = from;
  let right = to;
  const k =
    focusedIndex !== null &&
    focusedIndex >= run.first &&
    focusedIndex <= run.last
      ? focusedIndex
      : null;
  if (k !== null) {
    const [cellLeft, cellRight] = edgesOf(
      boxOf(cells[k].startMs, cells[k].endMs),
    );
    if (to - Math.max(from, cellRight) >= Math.min(to, cellLeft) - from) {
      left = Math.max(from, cellRight);
    } else right = Math.min(to, cellLeft);
  }
  // A chevron is drawn at a viewport edge by an unfocused, not compact cell of the run that crosses it.
  let earlier = false;
  let later = false;
  for (let i = run.first; i <= run.last; i++) {
    const { startMs, endMs } = cells[i];
    if (i === k || endMs <= viewportStartMs || startMs >= viewportEndMs) {
      continue;
    }
    if (boxOf(startMs, endMs).compact) continue;
    earlier ||=
      left === from && viewportStartMs > originMs && startMs < viewportStartMs;
    later ||= right === to && endMs > viewportEndMs;
  }
  // Fire's `placeText`: from the viewport's edge or the neighbour's, never outside the run's own card.
  left =
    Math.max(left, span.left) + s(TEXT_INSET + (earlier ? CHEVRON_ROOM : 0));
  right =
    Math.min(right, span.left + span.width) -
    s(later ? CHEVRON_ROOM : TEXT_INSET);
  return { left, width: right - left };
}
