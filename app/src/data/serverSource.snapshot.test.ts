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
  const keeper = new SnapshotKeeper(slottedFileKeyValueStore(files), pacing);
  let t = 0;
  const src = new ServerLineupSource(
    media,
    resumed.value,
    selection,
    undefined,
    pacing,
    undefined,
    keeper,
  );
  const load = () =>
    src.load({
      nowMs: 1_794_427_200_000n,
      offsetMinutes: 0,
      clock: () => (t += 5),
    });
  return { src, load, keeper };
}

describe("ServerLineupSource with a kept library snapshot", () => {
  it("keeps the library after a load, and the next start offers it as storedSnapshot", async () => {
    const files = new FakeFiles();
    const first = await source(files, ALL_LIBRARIES);
    const run = await first.load();
    if (run.kind !== "ok") throw new Error("load failed");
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
    const kept = [...files.files.values()].join("|");
    const empty = await source(files, {
      kind: "chosen",
      ids: new Set(["f".repeat(32)]),
    });
    await empty.load();
    expect([...files.files.values()].join("|")).toBe(kept);
  });
});
