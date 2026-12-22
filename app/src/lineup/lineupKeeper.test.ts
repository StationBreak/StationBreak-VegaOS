import {
  genre,
  lineupOf,
  rules,
  SERVER,
  starter,
  USER,
} from "@stationbreak/core/src/testing/lineupCodecFixtures";
import {
  encodeLineup,
  VERSION,
} from "@stationbreak/core/src/engine/lineup/lineupCodec";
import {
  copyLineupChannel,
  type Lineup,
} from "@stationbreak/core/src/engine/lineup/lineup";
import * as codec from "@stationbreak/core/src/engine/lineup/lineupCodec";
import { refreshMeta } from "@stationbreak/core/src/engine/lineup/refreshMeta";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import type { FilePort } from "../platform/filePort";
import { starterSource } from "@stationbreak/core/src/engine/lineup/lineup";
import { atFormat7 } from "@stationbreak/core/src/rules/formatSevenMove";
import {
  LineupFileStore,
  lineupFileKey,
  MOVE_MARKER_FLOOR_MS,
} from "./lineupFileStore";
import { LineupKeeper } from "./lineupKeeper";
import { rulesFormats } from "./rulesFormats";

class FakeFiles implements FilePort {
  readonly files = new Map<string, string>();
  failRead = false;
  failWrite = false;
  async exists(path: string) {
    return this.files.has(path);
  }
  async read(path: string) {
    if (this.failRead) throw new Error("io");
    const text = this.files.get(path);
    if (text === undefined) throw new Error("missing");
    return text;
  }
  async write(path: string, text: string) {
    if (this.failWrite) throw new Error("full");
    if (this.files.has(path)) throw new Error("AlreadyExists");
    this.files.set(path, text);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
}

const server: string = SERVER;
const user: string = USER;
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

function setup(files = new FakeFiles()) {
  const store = new LineupFileStore(slottedFileKeyValueStore(files));
  return { files, store, keeper: new LineupKeeper(store) };
}

const lineup = (): Lineup =>
  lineupOf([
    starter("a", 3, "on", rules("A", [genre("Drama")])),
    starter("b", 5, "shelf", rules("B", [genre("Comedy")])),
  ]);

// The same lineup with the viewer's "added" mark on channel b (switched on by the viewer, unedited starter): version 5.
const withAdded = (): Lineup => {
  const base = lineup();
  return {
    ...base,
    channels: base.channels.map((c) =>
      c.id.value === "starter:b"
        ? copyLineupChannel(c, { state: "on", viewerChoice: "added" })
        : c,
    ),
  };
};

describe("LineupKeeper", () => {
  it("refuses a save from before a later save or forget, and writes nothing", async () => {
    const { store, keeper } = setup();
    const { revision } = await keeper.start(server, user);
    expect(await keeper.save(server, user, withAdded(), refreshMeta())).toBe(
      true,
    );
    const newer = await store.load(server, user);
    expect(
      await keeper.save(
        server,
        user,
        lineup(),
        refreshMeta(),
        undefined,
        revision,
      ),
    ).toBe("changed");
    expect(await store.load(server, user)).toEqual(newer);

    const read = await keeper.start(server, user);
    expect(await keeper.forget(server, user)).toBe(true);
    expect(
      await keeper.save(
        server,
        user,
        lineup(),
        refreshMeta(),
        undefined,
        read.revision,
      ),
    ).toBe("changed");
    expect(await store.load(server, user)).toEqual({ kind: "absent" });
  });

  it("counts a save that failed to write: the file may have changed", async () => {
    const { files, keeper } = setup();
    const { revision } = await keeper.start(server, user);
    files.failWrite = true;
    expect(await keeper.save(server, user, lineup(), refreshMeta())).toBe(
      false,
    );
    files.failWrite = false;
    expect(keeper.changedSince(server, user, revision)).toBe(true);
    expect(
      await keeper.save(
        server,
        user,
        lineup(),
        refreshMeta(),
        undefined,
        revision,
      ),
    ).toBe("changed");
  });

  it("a write for one account does not refuse another's save", async () => {
    const { keeper } = setup();
    const otherUser = "0".repeat(32);
    const other = { ...lineup(), userId: otherUser } as unknown as Lineup;
    const mine = await keeper.start(server, user);
    await keeper.start(server, otherUser);
    expect(await keeper.save(server, otherUser, other, refreshMeta())).toBe(
      true,
    );
    expect(
      await keeper.save(
        server,
        user,
        lineup(),
        refreshMeta(),
        undefined,
        mine.revision,
      ),
    ).toBe(true);
  });

  it("starts a new account from nothing, writable", async () => {
    const { keeper } = setup();
    expect(await keeper.start(server, user)).toMatchObject({
      lineup: null,
      writable: true,
      reason: "new",
    });
  });

  it("round trip: what was saved, with its meta and the viewer's marks, is what the next start loads", async () => {
    const { files, keeper } = setup();
    await keeper.start(server, user);
    const meta = refreshMeta({ plannedLibraries: ["x1", "x2"] });
    expect(await keeper.save(server, user, withAdded(), meta)).toBe(true);
    // A new keeper over the same files: the next run.
    const next = await setup(files).keeper.start(server, user);
    expect(next.reason).toBe("loaded");
    expect(next.writable).toBe(true);
    expect(next.meta).toEqual(meta);
    expect(
      next.lineup?.channels.map((c) => [c.id.value, c.state, c.viewerChoice]),
    ).toEqual([
      ["starter:a", "on", "none"],
      ["starter:b", "on", "added"],
    ]);
  });

  it("writes the same bytes the codec gives (Fire's file), as text", async () => {
    const { store, keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, lineup(), refreshMeta());
    expect(await store.load(server, user)).toEqual({
      kind: "present",
      text: text(encodeLineup(lineup(), refreshMeta())),
    });
  });

  it("a file of a newer version is never written over: no lineup, not writable, the file untouched", async () => {
    const { store, keeper } = setup();
    const newer = `{"version":${VERSION + 1},"serverId":"${server}"}`;
    await store.save(server, user, newer);
    expect(await keeper.start(server, user)).toMatchObject({
      lineup: null,
      writable: false,
      reason: "newerVersion",
    });
    expect(await keeper.save(server, user, lineup(), refreshMeta())).toBe(
      false,
    );
    expect(await store.load(server, user)).toEqual({
      kind: "present",
      text: newer,
    });
    expect(await store.asideCopies(server, user)).toEqual([]);
  });

  it("an unreadable file is set aside whole, then the account is new and writable", async () => {
    const { store, keeper } = setup();
    await store.save(server, user, "{not a lineup");
    expect(await keeper.start(server, user)).toMatchObject({
      lineup: null,
      writable: true,
      reason: "setAside",
    });
    expect(await store.asideCopies(server, user)).toEqual(["{not a lineup"]);
    expect(await keeper.save(server, user, lineup(), refreshMeta())).toBe(true);
  });

  it("an unreadable file that cannot be set aside is left alone: not writable, never written over", async () => {
    const { files, store, keeper } = setup();
    await store.save(server, user, "{not a lineup");
    files.failWrite = true;
    expect(await keeper.start(server, user)).toMatchObject({
      lineup: null,
      writable: false,
      reason: "leftAlone",
    });
    files.failWrite = false;
    expect(await keeper.save(server, user, lineup(), refreshMeta())).toBe(
      false,
    );
    expect(await store.load(server, user)).toEqual({
      kind: "present",
      text: "{not a lineup",
    });
  });

  it("another account's lineup in this account's file is set aside like an unreadable one", async () => {
    const { store, keeper } = setup();
    const other = lineupOf([
      starter("a", 3, "on", rules("A", [genre("Drama")])),
    ]);
    const foreign = { ...other, userId: SERVER };
    await store.save(server, user, text(encodeLineup(foreign, refreshMeta())));
    expect(await keeper.start(server, user)).toMatchObject({
      lineup: null,
      reason: "setAside",
    });
  });

  it("a file that does not read is read-failed: no lineup, not writable, never absent", async () => {
    const { files, keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, lineup(), refreshMeta());
    files.failRead = true;
    expect(await setup(files).keeper.start(server, user)).toMatchObject({
      lineup: null,
      writable: false,
      reason: "readFailed",
    });
  });

  it("a save is refused for a lineup that is not this account's, or that does not read back as it was", async () => {
    const { store, keeper } = setup();
    await keeper.start(server, user);
    const foreign = { ...lineup(), userId: SERVER };
    expect(await keeper.save(server, user, foreign, refreshMeta())).toBe(false);
    expect(await store.load(server, user)).toEqual({ kind: "absent" });
  });

  it("an upgrade keeps a copy of the older file once, before the newer one replaces it", async () => {
    const { store, keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, lineup(), refreshMeta());
    const v3 = text(encodeLineup(lineup(), refreshMeta()));
    expect(JSON.parse(v3).version).toBe(3);
    await keeper.save(server, user, withAdded(), refreshMeta());
    expect(await store.copy(server, user, "v3-to5")).toBe(v3);
    // Saving the same version again makes no further copy and does not replace the first one.
    await keeper.save(server, user, lineup(), refreshMeta());
    await keeper.save(server, user, withAdded(), refreshMeta());
    expect(await store.copy(server, user, "v3-to5")).toBe(v3);
  });

  it("a save that fails leaves the file as it was and reports false; the next save re-reads the disk first", async () => {
    const { files, store, keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, lineup(), refreshMeta());
    const before = await store.load(server, user);
    files.failWrite = true;
    expect(await keeper.save(server, user, withAdded(), refreshMeta())).toBe(
      false,
    );
    expect(await store.load(server, user)).toEqual(before);
    files.failWrite = false;
    expect(await keeper.save(server, user, withAdded(), refreshMeta())).toBe(
      true,
    );
  });

  it("forget removes the file and its copies; the keeper then starts the account new", async () => {
    const { store, keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, lineup(), refreshMeta());
    await keeper.save(server, user, withAdded(), refreshMeta());
    expect(await keeper.forget(server, user)).toBe(true);
    expect(await store.load(server, user)).toEqual({ kind: "absent" });
    expect(await store.copy(server, user, "v3-to5")).toBeNull();
    expect(await keeper.start(server, user)).toMatchObject({ reason: "new" });
  });

  it("an id that is not a planner id has no file", async () => {
    const { keeper } = setup();
    expect(await keeper.start("Server", user)).toMatchObject({
      lineup: null,
      writable: false,
    });
    expect(await keeper.forget("Server", user)).toBe(false);
  });
});

// The refresh behind the screen starts the account a second time, and a decode is seconds of JS on a Fire TV stick (#462): the
// last text the keeper decoded or saved is answered from memory, and only a file that changed is decoded.
describe("LineupKeeper decodes only what it has not decoded", () => {
  afterEach(() => jest.restoreAllMocks());

  it("a second start of the same file decodes nothing and hands back the same lineup", async () => {
    const { files, keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, lineup(), refreshMeta());
    // A new run: the file is read and decoded once.
    const run = setup(files).keeper;
    const spy = jest.spyOn(codec, "decodeLineupSteps");
    const first = await run.start(server, user);
    const second = await run.start(server, user);
    expect(first.reason).toBe("loaded");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(second.lineup).toBe(first.lineup);
    expect(second.meta).toBe(first.meta);
  });

  it("a start after this keeper's own save decodes nothing again (the read-back is what the file holds)", async () => {
    const { keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, withAdded(), refreshMeta());
    const spy = jest.spyOn(codec, "decodeLineupSteps");
    const next = await keeper.start(server, user);
    expect(spy).not.toHaveBeenCalled();
    expect(next.lineup?.channels.map((c) => c.viewerChoice)).toEqual([
      "none",
      "added",
    ]);
  });

  it("a file that changed since is decoded, and what it holds is what the start gives", async () => {
    const { files, store, keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, lineup(), refreshMeta());
    expect((await keeper.start(server, user)).lineup?.channels).toHaveLength(2);
    // Another run wrote another lineup meanwhile.
    const other = lineupOf([
      starter("a", 3, "on", rules("A", [genre("Drama")])),
    ]);
    const elsewhere = setup(files).keeper;
    await elsewhere.start(server, user);
    expect(await elsewhere.save(server, user, other, refreshMeta())).toBe(true);
    expect(await store.load(server, user)).toMatchObject({ kind: "present" });
    const spy = jest.spyOn(codec, "decodeLineupSteps");
    const next = await keeper.start(server, user);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(next.lineup?.channels.map((c) => c.id.value)).toEqual(["starter:a"]);
  });

  it("forgetting the account forgets what was decoded", async () => {
    const { keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, lineup(), refreshMeta());
    expect(await keeper.forget(server, user)).toBe(true);
    expect(await keeper.start(server, user)).toMatchObject({
      lineup: null,
      reason: "new",
    });
  });
});

describe("the move marker and rules format 7 (Fire's FileLineupStore.moveMarker, keepRules7Copy)", () => {
  const at = MOVE_MARKER_FLOOR_MS + 5_000;
  const keeperAt = (files: FakeFiles, now: number) =>
    new LineupKeeper(
      new LineupFileStore(slottedFileKeyValueStore(files)),
      {},
      () => now,
    );
  const markerAt = async (files: FakeFiles, now: number) =>
    (await keeperAt(files, now).start(server, user)).moveMarkerMs;

  it("records the first start and gives it back ever after, a future one included", async () => {
    const files = new FakeFiles();
    expect(await markerAt(files, at)).toBe(BigInt(at));
    expect(await markerAt(files, at + 90_000_000)).toBe(BigInt(at));
    // The clock went back a week: the marker stands.
    expect(await markerAt(files, at - 7 * 86_400_000)).toBe(BigInt(at));
  });

  it("records nothing while the clock is before the build, and goes with the lineup", async () => {
    const files = new FakeFiles();
    expect(await markerAt(files, MOVE_MARKER_FLOOR_MS - 1)).toBeNull();
    expect(files.files.size).toBe(0);
    expect(await markerAt(files, at)).toBe(BigInt(at));
    await keeperAt(files, at).forget(server, user);
    expect(await markerAt(files, at + 1)).toBe(BigInt(at + 1));
  });

  it.each(["junk", String(MOVE_MARKER_FLOOR_MS - 1)])(
    "replaces a stored marker of %s",
    async (held) => {
      const files = new FakeFiles();
      const kv = slottedFileKeyValueStore(files);
      await kv.setItem(`${lineupFileKey(server, user)}.move`, held);
      expect(await markerAt(files, at)).toBe(BigInt(at));
    },
  );

  it("keeps a copy of the file before the first save that holds rules at 7", async () => {
    const { store, keeper } = setup();
    await keeper.start(server, user);
    await keeper.save(server, user, lineup(), refreshMeta());
    const before = await store.load(server, user);
    const moved = lineup();
    const seven: Lineup = {
      ...moved,
      channels: moved.channels.map((c) =>
        c.source.kind === "starter"
          ? copyLineupChannel(c, {
              source: starterSource({
                ...c.source,
                rules: atFormat7(c.source.rules),
              }),
            })
          : c,
      ),
    };
    expect(rulesFormats(seven)).toMatchObject({ v1: 0, v7: 2 });
    expect(await keeper.save(server, user, seven, refreshMeta())).toBe(true);
    expect(await store.copy(server, user, `v${VERSION}-rules7`)).toBeNull();
    const fileVersion = [1, 2, 3, 4, 5, 6].find(
      (n) =>
        before.kind === "present" && before.text.includes(`"version":${n}`),
    );
    expect(await store.copy(server, user, `v${fileVersion}-rules7`)).toBe(
      before.kind === "present" ? before.text : null,
    );
  });
});
