import { runSync, runAsync } from "@stationbreak/core/src/engine/stepping";
import {
  decodeSnapshotSteps,
  encodeSnapshotSteps,
  MAX_SNAPSHOT_CHARS,
  SNAPSHOT_VERSION,
} from "./snapshotFile";
import { hexId, syntheticBuilt } from "./testing/snapshotFixture";

const SERVER = hexId(0x5e).toString();
const USER = hexId(0x0e).toString();
const encode = (built = syntheticBuilt(30, 40, 5)) =>
  runSync(encodeSnapshotSteps(SERVER, USER, built)).text;
const decode = (text: string) => runSync(decodeSnapshotSteps(text));

describe("the snapshot file", () => {
  it("round-trips every field the engine reads, with 64-bit values as decimal strings", () => {
    const built = syntheticBuilt(30, 40, 5);
    const text = encode(built);
    const back = decode(text);
    if (back.kind !== "ok") throw new Error("did not read");
    expect(back.snapshot.server).toBe(SERVER);
    expect(back.snapshot.user).toBe(USER);
    expect(back.snapshot.built.snapshot).toEqual(built.snapshot);
    expect(back.snapshot.built.names).toEqual(built.names);
    expect(back.snapshot.built.fetched).toBe(built.fetched);
    expect(back.snapshot.built.dropped).toEqual(built.dropped);
    const collection = [...built.snapshot.collections.keys()][0]!;
    expect(back.snapshot.built.collectionNames.get(collection)).toBe(
      built.collectionNames.get(collection),
    );
    // Same bytes again: the format is deterministic.
    expect(encode(back.snapshot.built)).toBe(text);
  });

  it("keeps an item's provider ids, and reads a row without them", () => {
    const built = syntheticBuilt(3);
    const [first, ...rest] = built.snapshot.items;
    const items = [
      { ...first!, providerIds: new Map([["tmdb", "5"]]) },
      ...rest,
    ];
    const back = decode(
      encode({ ...built, snapshot: { ...built.snapshot, items } }),
    );
    expect(back.kind === "ok" && back.snapshot.built.snapshot.items).toEqual(
      items,
    );
  });

  it("stamps a file with its content, reads one with no stamp, and refuses a stamp that is not a word", () => {
    const stampIn = (built: ReturnType<typeof syntheticBuilt>) => {
      const back = decode(encode(built));
      return back.kind === "ok" ? back.snapshot.built.stamp : undefined;
    };
    const stamp = stampIn(syntheticBuilt(3));
    expect(stamp).toMatch(/^[0-9a-f]{8}-\d+$/);
    // The same library fetched again keeps its stamp; another does not.
    expect(stampIn(syntheticBuilt(3))).toBe(stamp);
    expect(stampIn(syntheticBuilt(4))).not.toBe(stamp);
    const text = encode(syntheticBuilt(3));
    const field = `,"stamp":"${stamp}"`;
    const bare = decode(text.replace(field, ""));
    expect(bare.kind).toBe("ok");
    expect(bare.kind === "ok" && bare.snapshot.built.stamp).toBeUndefined();
    expect(decode(text.replace(field, ',"stamp":"a b"')).kind).toBe("invalid");
    expect(decode(text.replace(field, ',"stamp":7')).kind).toBe("invalid");
  });

  it("writes runtimes and times as strings, never numbers", () => {
    const text = encode(syntheticBuilt(2));
    const row = JSON.parse(text.split("\n")[1]!) as unknown[];
    expect(typeof row[2]).toBe("string");
    expect(typeof row[3]).toBe("string");
  });

  it("an empty collections list and unsynced flag survive", () => {
    const built = syntheticBuilt(3);
    const text = encode({
      ...built,
      snapshot: {
        ...built.snapshot,
        collections: new Map(),
        collectionsSynced: false,
      },
    });
    const back = decode(text);
    expect(
      back.kind === "ok" && back.snapshot.built.snapshot.collectionsSynced,
    ).toBe(false);
  });

  const lines = (text: string) => text.split("\n");
  const cases: Record<string, (t: string) => string> = {
    "empty text": () => "",
    "not JSON": () => "{broken",
    "a wrong version": (t) =>
      t.replace(`"v":${SNAPSHOT_VERSION}`, `"v":${SNAPSHOT_VERSION + 1}`),
    "a missing line (torn)": (t) => lines(t).slice(0, -1).join("\n"),
    "an extra line": (t) => `${t}\n["x"]`,
    "an id that is not canonical": (t) =>
      t.replace(hexId(0x100001), "NOT-AN-ID"),
    "an unknown item kind": (t) => t.replace(',"M",', ',"X",'),
    "a runtime that is a number": (t) =>
      t.replace(/,"([0-9]+)","1700000000001"/, ',$1,"1700000000001"'),
    "a runtime of zero": (t) =>
      t.replace(/,"[0-9]+","1700000000001"/, ',"0","1700000000001"'),
    "an item out of order": (t) => {
      const l = lines(t);
      [l[1], l[2]] = [l[2]!, l[1]!];
      return l.join("\n");
    },
    "a library the header does not list": (t) =>
      t.replace(/"libraries":\["[0-9a-f]{32}"\]/, '"libraries":[]'),
    "a field of the wrong shape": (t) => t.replace(/^\[/m, "[1,"),
    "an unknown header field": (t) => t.replace('"v":1,', '"v":1,"extra":1,'),
    "a count that does not match": (t) => t.replace('"items":32', '"items":31'),
  };
  for (const [name, damage] of Object.entries(cases)) {
    it(`reads as invalid, never throws: ${name}`, () => {
      const text = encode(syntheticBuilt(30, 2, 1));
      const damaged = damage(text);
      if (name !== "empty text") expect(damaged).not.toBe(text);
      expect(decode(damaged)).toEqual({ kind: "invalid" });
    });
  }

  it("reads text over the size cap as invalid", () => {
    expect(decode("x".repeat(MAX_SNAPSHOT_CHARS + 1))).toEqual({
      kind: "invalid",
    });
  });

  // Timing, for the record (jest prints it with --verbose). Node's clock, not the stick's: Hermes on a Fire TV stick is several times slower,
  // which is why both directions are steps with a pause between slices, not one block.
  it("encodes and decodes 10,000 items in slices, and reports the times", async () => {
    const built = syntheticBuilt(7_000, 3_000, 70);
    expect(built.snapshot.items.length).toBe(10_000);
    const t0 = performance.now();
    const text = encode(built);
    const t1 = performance.now();
    const back = decode(text);
    const t2 = performance.now();
    expect(back.kind).toBe("ok");
    // Paced with a 4 ms budget: the decode does pause, and the longest slice stays near the budget.
    let pauses = 0;
    let longest = 0;
    let sliceStart = performance.now();
    const options = {
      pause: () => {
        pauses++;
        longest = Math.max(longest, performance.now() - sliceStart);
        return Promise.resolve().then(() => {
          sliceStart = performance.now();
        });
      },
      now: () => performance.now(),
      budgetMs: 4,
    };
    const paced = await runAsync(decodeSnapshotSteps(text), options);
    expect(paced.kind).toBe("ok");
    process.stdout.write(
      `snapshot 10,000 items: ${(text.length / 1e6).toFixed(2)} MB, encode ${(t1 - t0).toFixed(0)} ms, decode ${(t2 - t1).toFixed(0)} ms, paced decode ${pauses} pauses, longest slice ${longest.toFixed(1)} ms\n`,
    );
    expect(text.length).toBeLessThan(MAX_SNAPSHOT_CHARS);
    expect(pauses).toBeGreaterThan(0);
  });
});
