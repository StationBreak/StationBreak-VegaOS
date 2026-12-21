import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  storedSession,
  userId,
} from "@stationbreak/core";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { PersistedDays } from "@stationbreak/core/src/engine/lineup/persistedDays";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import { DayKeeper } from "../lineup/dayKeeper";
import { LineupFileStore } from "../lineup/lineupFileStore";
import { LineupKeeper } from "../lineup/lineupKeeper";
import { SnapshotKeeper } from "../lineup/snapshotKeeper";
import type { FilePort } from "../platform/filePort";
import {
  ALL_LIBRARIES,
  type LibrarySelection,
} from "../libraries/librarySelection";
import { plannerId } from "./snapshotBuilder";
import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import { snapshotOf } from "../runEngine";
import * as plan from "./plan";
import { ServerLineupSource } from "./serverSource";
import { backgroundYield, yieldNow } from "./yieldNow";
import {
  FakeJellyfin,
  SERVER_ID,
  SYNTHETIC_TOKEN,
  USER_ID,
} from "./testing/fakeJellyfin";
// Which pause a run takes (#462): a load the viewer waits on and the launch from stored days use `yieldNow`; the refresh behind the
// screen, the saves after it and `warmLayouts` use `backgroundYield`. The pauses are counted, and neither waits.
jest.mock("./yieldNow", () => ({
  BACKGROUND_PAUSE_MS: 50,
  yieldNow: jest.fn(() => Promise.resolve()),
  backgroundYield: jest.fn(() => Promise.resolve()),
}));

const NOW_MS = 1_794_427_200_000n;
// A clock that jumps, so every slice has spent its budget and the run pauses between steps.
const spent = () => {
  let t = 0;
  return () => (t += 1_000);
};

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

async function world(files: FakeFiles, selection: LibrarySelection) {
  const fake = new FakeJellyfin();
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
  const pacing = { now: spent(), budgetMs: 1 };
  const snapshots = new SnapshotKeeper(kv, pacing);
  const src = new ServerLineupSource(
    media,
    resumed.value,
    selection,
    undefined,
    pacing,
    new LineupKeeper(new LineupFileStore(kv), pacing),
    snapshots,
    new PersistedDays(new DayKeeper(kv), "0.1.0", () => undefined),
  );
  const load = (background?: boolean) =>
    src.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: spent(),
      background,
    });
  return { src, load, snapshots };
}

const counts = () => ({
  foreground: (yieldNow as jest.Mock).mock.calls.length,
  background: (backgroundYield as jest.Mock).mock.calls.length,
});
const reset = () => {
  (yieldNow as jest.Mock).mockClear();
  (backgroundYield as jest.Mock).mockClear();
};
describe("which pause a run takes", () => {
  beforeEach(reset);

  it("a load the viewer waits on pauses with the foreground yield only", async () => {
    const { load } = await world(new FakeFiles(), ALL_LIBRARIES);
    expect((await load()).kind).toBe("ok");
    const c = counts();
    expect(c.foreground).toBeGreaterThan(0);
    expect(c.background).toBe(0);
  });

  it("the refresh behind the screen pauses with the background yield only, saving the lineup too", async () => {
    const files = new FakeFiles();
    const { load } = await world(files, ALL_LIBRARIES);
    expect((await load(true)).kind).toBe("ok");
    expect(files.files.size).toBeGreaterThan(0);
    const c = counts();
    expect(c.background).toBeGreaterThan(0);
    expect(c.foreground).toBe(0);
  });

  it("the library and days kept after the screen is up pause with the background yield only", async () => {
    const files = new FakeFiles();
    const first = await world(files, ALL_LIBRARIES);
    expect((await first.load()).kind).toBe("ok");
    reset();
    await first.src.afterShown(() => true);
    const c = counts();
    expect(c.background).toBeGreaterThan(0);
    expect(c.foreground).toBe(0);
  });

  it("a launch from stored days restores with the foreground yield; warmLayouts behind it idles", async () => {
    const files = new FakeFiles();
    const first = await world(files, ALL_LIBRARIES);
    expect((await first.load()).kind).toBe("ok");
    await first.src.afterShown(() => true);
    const read = await first.snapshots.read(
      plannerId(SERVER_ID)!,
      plannerId(USER_ID)!,
    );
    if (read.kind !== "present") throw new Error("not kept");
    const snap = read.snapshot;
    const again = await world(files, {
      kind: "chosen",
      ids: new Set(snap.libraries),
    });
    // `warmLayouts` is held back here so what the launch awaits is counted alone.
    const warm = jest.spyOn(plan, "warmLayouts").mockResolvedValue();
    reset();
    const stored = await again.src.loadStored({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: spent(),
    });
    expect(stored).not.toBeNull();
    // Everything the launch awaited paused with the foreground yield, and none of it with the background one.
    const awaited = counts();
    expect(awaited.foreground).toBeGreaterThan(0);
    expect(awaited.background).toBe(0);
    expect(warm).toHaveBeenCalledTimes(1);
    warm.mockRestore();
    // `warmLayouts` is not awaited by the screen: it idles.
    reset();
    await plan.warmLayouts(stored!.days, { now: spent(), budgetMs: 1 });
    const warmed = counts();
    expect(warmed.background).toBeGreaterThan(0);
    expect(warmed.foreground).toBe(0);
  });

  it("prepareDays, which the screen does not await, idles between slices by default", async () => {
    const { snapshot, names } = snapshotOf(new SyntheticLibrary(300));
    const planned = plan.planAndBuild(snapshot, names, {
      server: canonicalId("5e".padStart(32, "0")),
      user: canonicalId("5f".padStart(32, "0")),
      nowMs: NOW_MS,
      offsetMinutes: 0,
      collectionNames: new CollectionNames(new Map()),
      clock: () => 0,
    });
    reset();
    await planned.prepareDays!(NOW_MS + 36n * 3_600_000n, {
      now: spent(),
      budgetMs: 1,
    });
    const c = counts();
    expect(c.background).toBeGreaterThan(0);
    expect(c.foreground).toBe(0);
  });
});
