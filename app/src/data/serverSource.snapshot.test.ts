import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  storedSession,
  userId,
} from "@stationbreak/core";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import { LineupFileStore } from "../lineup/lineupFileStore";
import { LineupKeeper } from "../lineup/lineupKeeper";
import { SnapshotKeeper } from "../lineup/snapshotKeeper";
import type { FilePort } from "../platform/filePort";
import {
  ALL_LIBRARIES,
  type LibrarySelection,
} from "../libraries/librarySelection";
import { ServerLineupSource } from "./serverSource";
import {
  FakeJellyfin,
  SERVER_ID,
  syntheticContent,
  SYNTHETIC_TOKEN,
  USER_ID,
} from "./testing/fakeJellyfin";
import { plannerId } from "./snapshotBuilder";

// The server path with the kept library snapshot: written after a load that fetched the library, read by the next start and
// offered as `storedSnapshot`, and never planned from by this source. Synthetic data only.

const server = plannerId(SERVER_ID)!;
const user = plannerId(USER_ID)!;

class FakeFiles implements FilePort {
  readonly files = new Map<string, string>();
  async exists(path: string) {
    return this.files.has(path);
  }
  async read(path: string) {
    const text = this.files.get(path);
    if (text === undefined) throw new Error("missing");
    return text;
  }
  async write(path: string, text: string) {
    if (this.files.has(path)) throw new Error("AlreadyExists");
    this.files.set(path, text);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
}

const pacing = { pause: () => Promise.resolve(), now: () => 0 };

async function source(
  files: FakeFiles,
  selection: LibrarySelection,
  fake = new FakeJellyfin(),
  lineups?: LineupKeeper,
  keeper = new SnapshotKeeper(slottedFileKeyValueStore(files), pacing),
) {
  const media = new JellyfinMediaServer(
    fake,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "0.0.1"),
    { timeoutMs: 1000 },
  );
  const resumed = await media.resume(
    storedSession(
      userId(USER_ID),
      new AccessToken(SYNTHETIC_TOKEN),
      serverId(SERVER_ID),
      serverAddress("Https", "media.example", 443),
      null,
    ),
  );
  if (resumed.kind !== "ok") throw new Error("setup");
  let t = 0;
  const src = new ServerLineupSource(
    media,
    resumed.value,
    selection,
    undefined,
    pacing,
    lineups,
    keeper,
  );
  const load = (background?: boolean) =>
    src.load({
      nowMs: 1_794_427_200_000n,
      offsetMinutes: 0,
      clock: () => (t += 5),
      background,
    });
  return { src, load, keeper };
}

describe("ServerLineupSource with a kept library snapshot", () => {
  it("keeps the library after a load, and the next start offers it as storedSnapshot", async () => {
    const files = new FakeFiles();
    const first = await source(files, ALL_LIBRARIES);
    const run = await first.load();
    if (run.kind !== "ok") throw new Error("load failed");
    // Not before the screen is up.
    expect((await first.keeper.read(server, user)).kind).toBe("absent");
    await first.src.afterShown(() => true);
    // ALL_LIBRARIES is not a chosen set: written, but not offered (the chosen ids are what it must match).
    expect((await first.keeper.read(server, user)).kind).toBe("present");
    expect(
      await (await source(files, ALL_LIBRARIES)).src.storedSnapshot(),
    ).toBeNull();
  });

  it("offers the kept snapshot when the chosen libraries are the ones it was built from, and not otherwise", async () => {
    const files = new FakeFiles();
    const probe = await source(files, ALL_LIBRARIES);
    const ids = (await probe.keeper.read(server, user)).kind; // nothing yet
    expect(ids).toBe("absent");
    const fake = new FakeJellyfin();
    const libs = await (async () => {
      const s = await source(files, ALL_LIBRARIES, fake);
      const r = await s.load();
      if (r.kind !== "ok") throw new Error("load failed");
      await s.src.afterShown(() => true);
      const read = await s.keeper.read(server, user);
      if (read.kind !== "present") throw new Error("not kept");
      return read.snapshot.libraries;
    })();
    const same = await source(files, { kind: "chosen", ids: new Set(libs) });
    const offered = await same.src.storedSnapshot();
    expect(offered?.built.snapshot.items.length).toBeGreaterThan(0);
    const other = await source(files, {
      kind: "chosen",
      ids: new Set([libs[0]!, "f".repeat(32)]),
    });
    expect(await other.src.storedSnapshot()).toBeNull();
  });

  it("does not keep a library that gave no items, and leaves the one kept", async () => {
    const files = new FakeFiles();
    const first = await source(files, ALL_LIBRARIES);
    await first.load();
    await first.src.afterShown(() => true);
    const kept = [...files.files.values()].join("|");
    const empty = await source(files, {
      kind: "chosen",
      ids: new Set(["f".repeat(32)]),
    });
    await empty.load();
    await empty.src.afterShown(() => true);
    expect([...files.files.values()].join("|")).toBe(kept);
  });

  it("writes nothing once the screen is gone (afterShown with a dead isLive)", async () => {
    const files = new FakeFiles();
    const first = await source(files, ALL_LIBRARIES);
    await first.load();
    await first.src.afterShown(() => false);
    expect(files.files.size).toBe(0);
  });
});

describe("a library that had items and now lists none", () => {
  const base = syntheticContent();
  const libs = base.libraries.map((l) => l.id);
  const all: LibrarySelection = { kind: "chosen", ids: new Set(libs) };
  // The second library answers with nothing and a total of 0, as a server that is scanning it does.
  const emptied = () =>
    new FakeJellyfin({
      content: {
        ...base,
        libraries: base.libraries.map((l, n) =>
          n === 1 ? { ...l, items: [], series: [] } : l,
        ),
      },
    });
  const keep = async (files: FakeFiles) => {
    const first = await source(files, all, new FakeJellyfin({ content: base }));
    await first.load();
    await first.src.afterShown(() => true);
    return first.keeper;
  };
  const at = (files: FakeFiles, keeper: SnapshotKeeper) =>
    source(files, all, emptied(), undefined, keeper);

  it("changes nothing behind live TV, and is taken by a load the viewer waits on", async () => {
    const files = new FakeFiles();
    const keeper = await keep(files);
    expect(await (await at(files, keeper)).load(true)).toMatchObject({
      kind: "failure",
      error: { kind: "ServerError" },
    });
    expect((await (await at(files, keeper)).load()).kind).toBe("ok");
  });

  it("is held against the kept library when nothing has read it yet", async () => {
    const files = new FakeFiles();
    await keep(files);
    const next = await source(files, all, emptied());
    expect((await next.load(true)).kind).toBe("failure");
  });

  it("is taken when it never had items, with nothing kept or a kept library without them", async () => {
    const files = new FakeFiles();
    const kept = await source(files, all, emptied());
    await kept.load();
    await kept.src.afterShown(() => true);
    expect((await (await at(files, kept.keeper)).load(true)).kind).toBe("ok");
    files.files.clear();
    expect((await (await source(files, all, emptied())).load(true)).kind).toBe(
      "ok",
    );
  });
});

describe("a series the library listing leaves out", () => {
  const base = syntheticContent();
  const libs = base.libraries.map((l) => l.id);
  const all: LibrarySelection = { kind: "chosen", ids: new Set(libs) };
  const show = base.libraries[1]!.series[0]!;
  const content = {
    ...base,
    libraries: base.libraries.map((l) => ({
      ...l,
      series: l.series.filter((x) => x.Id !== show.Id),
    })),
  };
  const load = async (options: {
    lookups?: (typeof show)[];
    lookupStatus?: number;
  }) => {
    const fake = new FakeJellyfin({ content, ...options });
    const s = await source(new FakeFiles(), all, fake);
    const result = await s.load();
    await s.src.afterShown(() => true);
    const kept = await s.keeper.read(server, user);
    return {
      result,
      asked: fake.paths.filter((p) => p === `/Items/${show.Id}`).length,
      has:
        kept.kind === "present" &&
        [...kept.snapshot.built.snapshot.series.keys()].includes(
          show.Id as never,
        ),
    };
  };

  it("is read once by its own id and kept", async () => {
    const got = await load({ lookups: [show] });
    expect(got.asked).toBe(1);
    expect(got.has).toBe(true);
  });

  it("is left out, and the load goes on, when it is gone or the server fails on it", async () => {
    for (const options of [{}, { lookupStatus: 500 }]) {
      const got = await load(options);
      expect(got.result.kind).toBe("ok");
      expect(got.has).toBe(false);
    }
  });

  it("fails the load when the session is refused", async () => {
    expect((await load({ lookupStatus: 401 })).result.kind).toBe("failure");
  });
});

describe("ServerLineupSource.loadStored", () => {
  const ARGS = {
    nowMs: 1_794_427_200_000n,
    offsetMinutes: 0,
    clock: () => 0,
  };
  const keeperOf = (files: FakeFiles) =>
    new LineupKeeper(new LineupFileStore(slottedFileKeyValueStore(files)));
  const chosen = (libs: readonly string[]): LibrarySelection => ({
    kind: "chosen",
    ids: new Set(libs),
  });

  // A first start that stores the lineup and, once the screen is up, the library.
  async function firstStart(withLineups = true) {
    const files = new FakeFiles();
    const first = await source(
      files,
      ALL_LIBRARIES,
      new FakeJellyfin(),
      withLineups ? keeperOf(files) : undefined,
    );
    const run = await first.load();
    if (run.kind !== "ok") throw new Error("load failed");
    await first.src.afterShown(() => true);
    const read = await first.keeper.read(server, user);
    if (read.kind !== "present") throw new Error("not kept");
    return { files, libs: read.snapshot.libraries, run: run.value };
  }

  it("builds the lineup from the stored lineup and library without asking the server", async () => {
    const { files, libs, run } = await firstStart();
    const fake = new FakeJellyfin();
    const again = await source(files, chosen(libs), fake, keeperOf(files));
    // (Signing the session in made two requests.)
    const resumed = fake.requests.length;
    const stored = await again.src.loadStored(ARGS);
    expect(stored).not.toBeNull();
    expect(stored!.channels.map((c) => c.name)).toEqual(
      run.channels.map((c) => c.name),
    );
    expect(stored!.counts.items).toBe(run.counts.items);
    expect(fake.requests).toHaveLength(resumed);
    // It stores nothing itself: the fetch that follows does.
    const before = [...files.files.values()].join("|");
    await again.src.afterShown(() => true);
    expect([...files.files.values()].join("|")).toBe(before);
  });

  it("is null for a first run, with no lineup stored, and with no store to read", async () => {
    const empty = new FakeFiles();
    const fresh = await source(
      empty,
      chosen(["a".repeat(32)]),
      undefined,
      keeperOf(empty),
    );
    expect(await fresh.src.loadStored(ARGS)).toBeNull();
    const { files, libs } = await firstStart(false);
    const noLineup = await source(
      files,
      chosen(libs),
      undefined,
      keeperOf(files),
    );
    expect(await noLineup.src.loadStored(ARGS)).toBeNull();
    const plain = await source(files, chosen(libs));
    expect(await plain.src.loadStored(ARGS)).toBeNull();
  });

  it("is null when the library choice is not the one that was kept, or is not a chosen set", async () => {
    const { files, libs } = await firstStart();
    const other = await source(
      files,
      chosen([libs[0]!, "f".repeat(32)]),
      undefined,
      keeperOf(files),
    );
    expect(await other.src.loadStored(ARGS)).toBeNull();
    const all = await source(files, ALL_LIBRARIES, undefined, keeperOf(files));
    expect(await all.src.loadStored(ARGS)).toBeNull();
  });

  it("is null once the load is given up", async () => {
    const { files, libs } = await firstStart();
    const again = await source(files, chosen(libs), undefined, keeperOf(files));
    expect(
      await again.src.loadStored({ ...ARGS, isCurrent: () => false }),
    ).toBeNull();
  });
});
