import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  storedSession,
  userId,
} from "@stationbreak/core";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import * as channelDaysModule from "@stationbreak/core/src/engine/lineup/channelDays";
import { LineupPlanner } from "@stationbreak/core/src/engine/lineup/lineupPlanner";
import {
  PersistedDays,
  type DaySnapshotEvent,
} from "@stationbreak/core/src/engine/lineup/persistedDays";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import { DayKeeper } from "../lineup/dayKeeper";
import { LineupFileStore } from "../lineup/lineupFileStore";
import {
  copyLineupChannel,
  starterSource,
} from "@stationbreak/core/src/engine/lineup/lineup";
import {
  genre,
  rules,
} from "@stationbreak/core/src/testing/lineupCodecFixtures";
import { lineupFileKey, MOVE_MARKER_FLOOR_MS } from "../lineup/lineupFileStore";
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
  syntheticContent,
  type FakeContent,
  SERVER_ID,
  SYNTHETIC_TOKEN,
  USER_ID,
} from "./testing/fakeJellyfin";
import { plannerId } from "./snapshotBuilder";

// A restart with the built days kept (Fire's `PersistedDays`, #463, #464): with the stored lineup, the stored library and days that are
// the ones for them, `loadStored` shows live TV from the days with no planner run and no pool pass; the days are planned and built
// again only in the fetch behind the screen, which keeps its own. Synthetic data only.

const server = plannerId(SERVER_ID)!;
const user = plannerId(USER_ID)!;
const NOW_MS = 1_794_427_200_000n;
const DAY_MS = 86_400_000n;
const ARGS = { nowMs: NOW_MS, offsetMinutes: 0, clock: () => 0 };
const pacing = { pause: () => Promise.resolve(), now: () => 0 };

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

const chosen = (libs: readonly string[]): LibrarySelection => ({
  kind: "chosen",
  ids: new Set(libs),
});

async function world(
  files: FakeFiles,
  selection: LibrarySelection,
  withDays = true,
  events: DaySnapshotEvent[] = [],
  content?: FakeContent,
) {
  const fake = new FakeJellyfin({ content });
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
  const kv = slottedFileKeyValueStore(files);
  const lineups = new LineupKeeper(new LineupFileStore(kv));
  const snapshots = new SnapshotKeeper(kv, pacing);
  const dayStore = new DayKeeper(kv);
  const days = new PersistedDays(dayStore, "0.1.0", (e) => events.push(e));
  let t = 0;
  const src = new ServerLineupSource(
    media,
    resumed.value,
    selection,
    undefined,
    pacing,
    lineups,
    snapshots,
    withDays ? days : undefined,
  );
  const load = (nowMs = NOW_MS) =>
    src.load({ nowMs, offsetMinutes: 0, clock: () => (t += 5) });
  return { src, load, lineups, snapshots, dayStore, fake, events };
}

// A first start: fetches, plans, stores the lineup, and once the screen is up the library and the days.
async function firstStart(nowMs = NOW_MS) {
  const files = new FakeFiles();
  const first = await world(files, ALL_LIBRARIES);
  const run = await first.load(nowMs);
  if (run.kind !== "ok") throw new Error("load failed");
  await first.src.afterShown(() => true);
  const read = await first.snapshots.read(server, user);
  if (read.kind !== "present") throw new Error("not kept");
  return { files, libs: read.snapshot.libraries, run: run.value, first };
}

const account = { server, user };

describe("a restart with the built days kept", () => {
  let planner: jest.SpyInstance;
  let pools: jest.SpyInstance;
  beforeEach(() => {
    planner = jest.spyOn(LineupPlanner, "planAsync");
    pools = jest.spyOn(channelDaysModule, "channelDaysAsync");
  });
  afterEach(() => jest.restoreAllMocks());

  const passes = () => ({
    planner: planner.mock.calls.length,
    pools: pools.mock.calls.length,
  });

  it("keeps today's days after a load, once the library they were built from is kept", async () => {
    const { first } = await firstStart();
    expect(await first.dayStore.names(account)).toHaveLength(1);
  });

  it("keeps only the days of the plan it stored when a change overtook the first", async () => {
    const { files } = await firstStart();
    const again = await world(files, ALL_LIBRARIES);
    const save = again.lineups.save.bind(again.lineups);
    let edited = false;
    jest
      .spyOn(again.lineups, "save")
      .mockImplementation(async (s, u, lineup, meta, pause, since) => {
        if (!edited) {
          edited = true;
          await save(s, u, lineup, meta);
        }
        return save(s, u, lineup, meta, pause, since);
      });
    const kept = jest.spyOn(PersistedDays.prototype, "save");
    const run = await again.load(NOW_MS + 1000n);
    if (run.kind !== "ok") throw new Error("load failed");
    await again.src.afterShown(() => true);
    expect(pools).toHaveBeenCalledTimes(3);
    expect(kept).toHaveBeenCalledTimes(1);
  });

  it("keeps nothing before the screen is up, and nothing when the snapshot was not kept", async () => {
    const files = new FakeFiles();
    const first = await world(files, ALL_LIBRARIES);
    const run = await first.load();
    if (run.kind !== "ok") throw new Error("load failed");
    expect(await first.dayStore.names(account)).toEqual([]);
    await first.src.afterShown(() => false);
    expect(await first.dayStore.names(account)).toEqual([]);
  });

  it("shows live TV from them with no planner run and no pool pass, and asks the server nothing", async () => {
    const { files, libs, run } = await firstStart();
    planner.mockClear();
    pools.mockClear();
    const events: DaySnapshotEvent[] = [];
    const again = await world(files, chosen(libs), true, events);
    const requests = again.fake.requests.length;
    const stored = await again.src.loadStored(ARGS);
    expect(stored).not.toBeNull();
    expect(passes()).toEqual({ planner: 0, pools: 0 });
    expect(events.map((e) => e.kind)).toEqual(["Hit"]);
    expect(again.fake.requests).toHaveLength(requests);
    // The same days, the same rows, the same lineup as the run that kept them.
    expect(
      stored!.channels.map((c) => [c.number, c.name, c.nowPlaying]),
    ).toEqual(run.channels.map((c) => [c.number, c.name, c.nowPlaying]));
    expect(stored!.days.map((d) => d.pool)).toEqual(
      run.days.map((d) => d.pool),
    );
    expect(stored!.days.map((d) => d.day.blocks)).toEqual(
      run.days.map((d) => d.day.blocks),
    );
    expect(stored!.lineup.channels.map((c) => c.id.value)).toEqual(
      run.lineup.channels.map((c) => c.id.value),
    );
    // It stores nothing itself.
    const before = [...files.files.values()].join("|");
    await again.src.afterShown(() => true);
    expect([...files.files.values()].join("|")).toBe(before);
  });

  it("control: without kept days the same restart plans and builds", async () => {
    const { files, libs } = await firstStart();
    planner.mockClear();
    pools.mockClear();
    const again = await world(files, chosen(libs), false);
    expect(await again.src.loadStored(ARGS)).not.toBeNull();
    expect(passes().planner).toBeGreaterThan(0);
    expect(passes().pools).toBeGreaterThan(0);
  });

  it("falls back to the plan when the day has passed (the day boundary), and builds the new day", async () => {
    const { files, libs, run } = await firstStart();
    planner.mockClear();
    const events: DaySnapshotEvent[] = [];
    const again = await world(files, chosen(libs), true, events);
    const stored = await again.src.loadStored({
      ...ARGS,
      nowMs: NOW_MS + DAY_MS,
    });
    expect(stored).not.toBeNull();
    expect(passes().planner).toBeGreaterThan(0);
    expect(events).toEqual([{ kind: "Miss", reason: "Absent" }]);
    expect(stored!.days[0].n).toBe(run.days[0].n + 1n);
  });

  it("falls back when the library kept is not the one the days were built from", async () => {
    const { files, libs } = await firstStart();
    // Another fetch kept a changed library (another stamp) and its days never made it to disk.
    const other = await world(
      files,
      ALL_LIBRARIES,
      false,
      [],
      syntheticContent(231),
    );
    const refetched = await other.load(NOW_MS + 1000n);
    if (refetched.kind !== "ok") throw new Error("load failed");
    await other.src.afterShown(() => true);
    planner.mockClear();
    const events: DaySnapshotEvent[] = [];
    const again = await world(files, chosen(libs), true, events);
    expect(await again.src.loadStored(ARGS)).not.toBeNull();
    expect(events).toEqual([{ kind: "Miss", reason: "Snapshot" }]);
    expect(passes().planner).toBeGreaterThan(0);
  });

  it("shows the kept days when the app closed between the two saves of the next fetch (#903)", async () => {
    const { files, libs } = await firstStart();
    const next = await world(files, ALL_LIBRARIES);
    let open = true;
    const write = next.snapshots.write.bind(next.snapshots);
    jest.spyOn(next.snapshots, "write").mockImplementation(async (...args) => {
      const stamp = await write(...args);
      open = false;
      return stamp;
    });
    const saves = jest.spyOn(PersistedDays.prototype, "save");
    const run = await next.load(NOW_MS + 1000n);
    if (run.kind !== "ok") throw new Error("load failed");
    await next.src.afterShown(() => open);
    expect(open).toBe(false);
    expect(saves).not.toHaveBeenCalled();
    planner.mockClear();
    pools.mockClear();
    const events: DaySnapshotEvent[] = [];
    const again = await world(files, chosen(libs), true, events);
    expect(await again.src.loadStored(ARGS)).not.toBeNull();
    expect(events.map((e) => e.kind)).toEqual(["Hit"]);
    expect(passes()).toEqual({ planner: 0, pools: 0 });
  });

  it("falls back when the stored lineup is not the one the days were built from", async () => {
    const { files, libs } = await firstStart();
    const again = await world(files, chosen(libs), true);
    const start = await again.lineups.start(server, user);
    await again.lineups.save(
      server,
      user,
      { ...start.lineup!, useMyCollections: !start.lineup!.useMyCollections },
      start.meta,
    );
    planner.mockClear();
    const events: DaySnapshotEvent[] = [];
    const next = await world(files, chosen(libs), true, events);
    expect(await next.src.loadStored(ARGS)).not.toBeNull();
    expect(events).toEqual([{ kind: "Miss", reason: "Lineup" }]);
    expect(passes().planner).toBeGreaterThan(0);
  });

  it("falls back when the days file does not read", async () => {
    const { files, libs } = await firstStart();
    // A character of the body changed, the slot's own framing (its length) kept: the slot reads, the days file does not.
    for (const [path, text] of files.files) {
      if (path.includes("stationbreak.days.v1.") && !path.includes("index")) {
        const at = text.length - 20;
        files.files.set(
          path,
          text.slice(0, at) +
            (text[at] === "1" ? "2" : "1") +
            text.slice(at + 1),
        );
      }
    }
    planner.mockClear();
    const events: DaySnapshotEvent[] = [];
    const again = await world(files, chosen(libs), true, events);
    expect(await again.src.loadStored(ARGS)).not.toBeNull();
    expect(events).toEqual([{ kind: "Miss", reason: "Unreadable" }]);
    expect(passes().planner).toBeGreaterThan(0);
  });

  it("is the fetch behind the screen that plans again and replaces the kept days", async () => {
    const { files, libs } = await firstStart();
    const [name] = await (
      await world(files, chosen(libs))
    ).dayStore.names(account);
    const again = await world(files, chosen(libs));
    expect(await again.src.loadStored(ARGS)).not.toBeNull();
    planner.mockClear();
    const saves = jest.spyOn(PersistedDays.prototype, "save");
    // The refresh: a later fetch of the same day, as `refreshBehind` runs it.
    const refreshed = await again.load(NOW_MS + 60_000n);
    if (refreshed.kind !== "ok") throw new Error("refresh failed");
    expect(passes().planner).toBeGreaterThan(0);
    await again.src.afterShown(() => true);
    expect(await again.dayStore.names(account)).toEqual([name]);
    expect(saves).toHaveBeenCalledTimes(1);
    // And the next restart shows the new days, again with no planner run.
    planner.mockClear();
    pools.mockClear();
    const next = await world(files, chosen(libs));
    expect(
      await next.src.loadStored({ ...ARGS, nowMs: NOW_MS + 60_000n }),
    ).not.toBeNull();
    expect(passes()).toEqual({ planner: 0, pools: 0 });
  });

  it("keeps the next day's days too, once they are prepared, as Fire keeps today's and the next", async () => {
    const { first, run } = await firstStart();
    expect(await first.dayStore.names(account)).toHaveLength(1);
    const next = run.days[0].epochEndMs;
    await run.prepareDays(next, { ...pacing });
    await first.src.afterShown(() => true);
    expect(await first.dayStore.names(account)).toHaveLength(2);
  });

  it("lays the restored days out behind the screen, one channel at a time", async () => {
    const { files, libs } = await firstStart();
    const again = await world(files, chosen(libs));
    const stored = await again.src.loadStored(ARGS);
    // Every day answers, laid out or not.
    expect(stored!.days.every((d) => d.day.blocks.length > 0)).toBe(true);
  });
});

describe("the move marker at a launch from the stored lineup", () => {
  it("moves an edited starter before the server is asked", async () => {
    const nowMs = BigInt(MOVE_MARKER_FLOOR_MS) + 3n * DAY_MS;
    const { files, libs, run } = await firstStart(nowMs);
    const target = run.lineup.channels.find((c) => c.state === "on")!;
    const again = await world(files, chosen(libs));
    const { lineup, meta } = await again.lineups.start(server, user);
    const edited = {
      ...lineup!,
      channels: lineup!.channels.map((c) =>
        c.id.value === target.id.value
          ? copyLineupChannel(c, {
              source: starterSource({
                recipeKey: (c.source as { recipeKey: string }).recipeKey,
                edited: true,
                rules: rules("Mine", [genre("Drama")]),
              }),
            })
          : c,
      ),
    };
    expect(await again.lineups.save(server, user, edited, meta)).toBe(true);
    await slottedFileKeyValueStore(files).setItem(
      `${lineupFileKey(server, user)}.move7`,
      String(MOVE_MARKER_FLOOR_MS),
    );

    const stored = await again.src.loadStored({ ...ARGS, nowMs });

    const moved = stored!.lineup.channels.find(
      (c) => c.id.value === target.id.value,
    )!;
    expect(
      (moved.source as { rules: { formatVersion: number } }).rules
        .formatVersion,
    ).toBe(7);
  });
});
