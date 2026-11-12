import { buildDemoGuideData } from "./demoData";
import { buildGuideModel } from "./guideModel";
import { DEFAULT_VIEWPORT_SPAN_MS, initialState } from "./guideNav";

// 2026-11-11T20:00:00Z.
const NOW = 1_794_427_200_000;

describe("demo data through the guide model", () => {
  it("builds a 6 h grid with focus on the playing channel from the synthetic engine run", () => {
    const data = buildDemoGuideData(1000, NOW);
    const model = buildGuideModel({
      days: data.days,
      nextDays: data.nextDays,
      nowMs: NOW,
      describe: data.describe,
    });
    expect(model.rows.length).toBeGreaterThan(0);
    for (const row of model.rows) {
      for (let i = 1; i < row.cells.length; i++) {
        expect(row.cells[i].startMs).toBeGreaterThanOrEqual(
          row.cells[i - 1].endMs,
        );
      }
    }
    const state = initialState(model, {
      nowMs: NOW,
      viewportSpanMs: DEFAULT_VIEWPORT_SPAN_MS,
      visibleRows: 5,
      currentChannel: data.currentChannel,
    });
    expect(state.focus).not.toBeNull();
  });
});
