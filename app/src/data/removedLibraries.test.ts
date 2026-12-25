import { runEngine } from "../runEngine";
import type { LineupResult } from "./lineupSource";
import { keepingDays, withoutLibraries } from "./removedLibraries";

const NOW_MS = 1_794_427_200_000n;
const HALF = "f".repeat(32);

/** The synthetic run, with every second item moved to another library. */
function twoLibraries(): LineupResult {
  const run = runEngine({
    librarySize: 200,
    nowMs: NOW_MS,
    offsetMinutes: 0,
    clock: () => 0,
  });
  const items = run.library.snapshot.items.map((entry, i) =>
    i % 2 === 0 ? { ...entry, libraryId: HALF } : entry,
  );
  return {
    ...run,
    library: {
      ...run.library,
      snapshot: { ...run.library.snapshot, items },
    },
  } as unknown as LineupResult;
}

describe("a removed library's programmes", () => {
  const run = twoLibraries();
  const all = new Set(run.library.snapshot.items.map((e) => e.libraryId));
  const others = new Set([...all].filter((id) => id !== HALF));
  const gone = new Set(
    run.library.snapshot.items
      .filter((e) => e.libraryId === HALF)
      .map((e) => e.item.id),
  );

  it("is the same run when no library left", async () => {
    expect(await withoutLibraries(run, all, NOW_MS)).toBe(run);
  });

  it("leaves no day's pool with an item of it", async () => {
    const after = await withoutLibraries(run, others, NOW_MS);
    expect(run.days.some((d) => d.pool.some((i) => gone.has(i.id)))).toBe(true);
    for (const day of after.days) {
      expect(day.pool.some((i) => gone.has(i.id))).toBe(false);
    }
  });

  it("is kept over the days built after it, for the same day only", async () => {
    const after = await withoutLibraries(run, others, NOW_MS);
    expect(keepingDays(run, after.days).days).toEqual(after.days);
    const tomorrow = after.days.map((day) => ({ ...day, n: day.n + 1n }));
    expect(keepingDays(run, tomorrow).days).toEqual(run.days);
  });
});
