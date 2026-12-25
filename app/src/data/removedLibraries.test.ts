import { runEngine } from "../runEngine";
import type { LineupResult } from "./lineupSource";
import {
  decodeRepairs,
  encodeRepairs,
  recordOf,
  repairedRun,
  withoutLibraries,
} from "./removedLibraries";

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

  const account = { server: "server", user: "user" };
  const record = async () => {
    const after = await withoutLibraries(run, others, NOW_MS);
    return { after, record: recordOf(account, run, after, null) };
  };

  it("is read back as written, by its account only", async () => {
    const { record: written } = await record();
    const text = encodeRepairs(written);
    expect(decodeRepairs(text, "server", "user")).toEqual(written);
    expect(decodeRepairs(text, "server", "other")).toBeNull();
    expect(decodeRepairs("{", "server", "user")).toBeNull();
    expect(decodeRepairs(null, "server", "user")).toBeNull();
  });

  it("is not read from a damaged store, and a day with a gap is left as built", async () => {
    const { record: written } = await record();
    const text = (change: object) =>
      encodeRepairs({ ...written, ...change } as never);
    for (const damaged of [
      text({ days: [{}] }),
      text({ days: [{ ...written.days[0], blocks: "none" }] }),
      text({ days: [{ ...written.days[0], blocks: [null] }] }),
      JSON.stringify({ server: "server", user: "user", days: [], info: 1 }),
    ]) {
      expect(decodeRepairs(damaged, "server", "user")).toBeNull();
    }
    const gapped = {
      ...written,
      days: written.days.map((d) => ({
        ...d,
        blocks: [d.blocks[0]!, d.blocks[d.blocks.length - 1]!],
      })),
    };
    expect(() => repairedRun(run, gapped, () => {})).not.toThrow();
  });

  it("is laid over the days built afterwards, and those built from them, for the same day", async () => {
    const { after, record: written } = await record();
    const built = repairedRun(run, written, () => {});
    expect(built.days.map((d) => d.day.blocks)).toEqual(
      after.days.map((d) => d.day.blocks),
    );
    expect(built.daysAt(NOW_MS).map((d) => d.day.blocks)).toEqual(
      after.days.map((d) => d.day.blocks),
    );
    const again = await built.replanAsync([], NOW_MS);
    expect(again.days.map((d) => d.day.blocks)).toEqual(
      after.days.map((d) => d.day.blocks),
    );
    const tomorrow = NOW_MS + 86_400_000n;
    expect(built.daysAt(tomorrow).map((d) => d.day.blocks)).toEqual(
      run.daysAt(tomorrow).map((d) => d.day.blocks),
    );
  });

  it("leaves a channel changed since as built", async () => {
    const { record: written } = await record();
    const changed = {
      ...written,
      days: written.days.map((d) => ({ ...d, source: "changed" })),
    };
    const built = repairedRun(run, changed, () => {});
    expect(built.days.map((d) => d.day.blocks)).toEqual(
      run.days.map((d) => d.day.blocks),
    );
  });

  it("is dropped by a reset", async () => {
    const { record: written } = await record();
    const onReset = jest.fn();
    const built = repairedRun(run, written, onReset);
    await built.replanAsync([], NOW_MS, undefined, true);
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("still names the removed programmes once the library does not", async () => {
    const { record: written } = await record();
    const without = { ...run, describe: () => null };
    const built = repairedRun(without, written, () => {});
    expect(written.info.size).toBeGreaterThan(0);
    for (const [id, info] of written.info) {
      expect(built.describe(id)).toEqual(info);
    }
  });
});
