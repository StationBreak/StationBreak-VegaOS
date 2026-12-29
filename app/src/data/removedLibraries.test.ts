import { lostRepairedDay, type CanonicalId } from "@stationbreak/core";
import { runEngine } from "../runEngine";
import type { LineupResult } from "./lineupSource";
import {
  decodeRepairs,
  encodeRepairs,
  keptOverRefresh,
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

  // A fetch's run: the same days built anew, over a library without the gone items.
  const fetched = (): LineupResult => ({
    ...run,
    library: {
      ...run.library,
      snapshot: {
        ...run.library.snapshot,
        items: run.library.snapshot.items.filter((e) => !gone.has(e.item.id)),
      },
    },
  });
  const keeper = () => ({
    read: jest.fn(async (): Promise<string | null> => null),
    write: jest.fn(async (_text: string | null) => true),
  });

  it("a fetch that lists everything is shown as built, and nothing is written", async () => {
    const kept = keeper();
    const fresh = { ...run };
    expect(
      await keptOverRefresh(
        run,
        fresh,
        { server: "s", user: "u" },
        kept,
        NOW_MS,
      ),
    ).toBe(fresh);
    expect(kept.write).not.toHaveBeenCalled();
  });

  it("a fetch with items gone changes only their blocks in today's days, and writes the repair", async () => {
    const kept = keeper();
    const fresh = fetched();
    const listed = new Set(fresh.library.snapshot.items.map((e) => e.item.id));
    const gone = new Set(
      run.library.snapshot.items
        .map((e) => e.item.id)
        .filter((id) => !listed.has(id)),
    );
    const shown = await keptOverRefresh(
      run,
      fresh,
      { server: "server", user: "user" },
      kept,
      NOW_MS,
    );
    expect(shown.days.map((d) => d.day.blocks)).toEqual(
      run.days.map((d) => lostRepairedDay(d, NOW_MS, gone).day.blocks),
    );
    expect(
      decodeRepairs(kept.write.mock.calls[0]![0], "server", "user"),
    ).not.toBeNull();
  });

  it("airs a re-added programme under its new id, where the fetch's channel pool holds it", async () => {
    const [at, later] = run.days
      .flatMap((d, n) => d.day.blocks.map((b) => [n, b] as const))
      .find(([, b]) => b.startMs > NOW_MS && b.content.kind === "Program")!;
    const old = later.content.kind === "Program" ? later.content.itemId : "";
    const added = "e".repeat(32) as CanonicalId;
    const rows = (id: string) =>
      run.library.snapshot.items.map((e) =>
        e.item.id === old
          ? {
              ...e,
              item: { ...e.item, id: id as CanonicalId },
              providerIds: new Map([["tmdb", "5"]]),
            }
          : e,
      );
    const over = (id: string): LineupResult => ({
      ...run,
      library: {
        ...run.library,
        snapshot: { ...run.library.snapshot, items: rows(id) },
      },
    });
    const fresh = {
      ...over(added),
      days: run.days.map((d) => ({
        ...d,
        pool: d.pool.map((i) => (i.id === old ? { ...i, id: added } : i)),
      })),
    };
    const shown = await keptOverRefresh(
      over(old),
      fresh,
      { server: "s", user: "u" },
      keeper(),
      NOW_MS,
    );
    const block = shown.days[at]!.day.blocks.find(
      (b) => b.startMs === later.startMs,
    )!;
    expect(block.content).toEqual({ ...later.content, itemId: added });
  });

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
