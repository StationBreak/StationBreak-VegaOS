import { mapBounded } from "./mapBounded";

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe("mapBounded", () => {
  it("returns results in input order and never exceeds the limit", async () => {
    let live = 0;
    let peak = 0;
    const out = await mapBounded([5, 4, 3, 2, 1, 0], 4, async (n) => {
      peak = Math.max(peak, ++live);
      for (let i = 0; i < n; i++) await tick();
      live--;
      return n * 2;
    });
    expect(out).toEqual([10, 8, 6, 4, 2, 0]);
    expect(peak).toBe(4);
  });

  it("starts nothing more after a failure, and says false", async () => {
    const started: number[] = [];
    const out = await mapBounded([0, 1, 2, 3, 4, 5], 2, async (n) => {
      started.push(n);
      await tick();
      return n === 1 ? false : n;
    });
    expect(out).toBe(false);
    expect(started.length).toBeLessThan(6);
  });

  it("handles no items", async () => {
    expect(await mapBounded([], 4, async () => 1)).toEqual([]);
  });
});
