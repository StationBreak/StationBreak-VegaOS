import { cellBox, COMPACT_BELOW, MIN_CELL_WIDTH } from "./guideCells";

const MIN = 60_000;
const s = (px: number) => px;
const SPAN = 90 * MIN;
const GRID = 1800;

describe("cellBox (Fire's CellPlace)", () => {
  it("keeps a cell's true place past the viewport, inset 0.5 dp each side: the row clips it", () => {
    const box = cellBox(-30 * MIN, 30 * MIN, 0, SPAN, GRID, s);
    expect(box.left).toBe((-30 * MIN * GRID) / SPAN + 1);
    expect(box.width).toBe((60 * MIN * GRID) / SPAN - 2);
    expect(box.compact).toBe(false);
  });

  it("never draws a cell narrower than Fire's minimum", () => {
    const box = cellBox(0, 1 * MIN, 0, SPAN, GRID, s);
    expect(box.width).toBe(MIN_CELL_WIDTH - 2);
    expect(box.compact).toBe(true);
  });

  it("is compact under 96 design pixels of time in view and not at it", () => {
    const px = (n: number) => (n / GRID) * SPAN;
    expect(cellBox(0, px(COMPACT_BELOW - 1), 0, SPAN, GRID, s).compact).toBe(
      true,
    );
    expect(cellBox(0, px(COMPACT_BELOW), 0, SPAN, GRID, s).compact).toBe(false);
  });
});
