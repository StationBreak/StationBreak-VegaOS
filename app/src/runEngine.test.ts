import { SyntheticLibrary, syntheticSnapshot } from "@stationbreak/core";
import { runEngine, snapshotOf } from "./runEngine";

// 2026-11-11T20:00:00Z, a Wednesday evening.
const NOW_MS = 1_794_427_200_000n;

describe("runEngine", () => {
  it("builds the same snapshot items and series as syntheticSnapshot", () => {
    const expected = syntheticSnapshot(300);
    const { snapshot } = snapshotOf(new SyntheticLibrary(300));
    expect(snapshot.items).toEqual(expected.items);
    expect(snapshot.series).toEqual(expected.series);
    expect(snapshot.items.length).toBeGreaterThan(0);
  });


  const ticks = () => {
    let t = 0;
    return () => (t += 5);
  };

  it("plans a lineup and builds today for a synthetic library", () => {
    const run = runEngine({
      librarySize: 1000,
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    expect(run.librarySize).toBe(1000);
    expect(run.channels.length).toBeGreaterThan(0);
    const numbers = run.channels.map((c) => c.number);
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    // The fake clock ticks 5 ms per read, so each stage took one tick.
    expect(run.timings).toEqual({ snapshotMs: 5, planMs: 5, daysMs: 5 });
  });

  it("shows what is on at the moment, from the day blocks", () => {
    const run = runEngine({
      librarySize: 1000,
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    const playing = run.channels.filter((c) => c.nowPlaying !== null);
    expect(playing.length).toBeGreaterThan(0);
    // Synthetic names only.
    for (const c of playing) {
      expect(c.nowPlaying).toMatch(/^Item \d+$/);
    }
  });

  it("is the same every time for the same inputs", () => {
    const args = {
      librarySize: 1000,
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    };
    const a = runEngine(args);
    const b = runEngine({ ...args, clock: ticks() });
    expect(b.channels).toEqual(a.channels);
  });
});
