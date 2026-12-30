import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import type { FilePort } from "../platform/filePort";
import { hexId, syntheticBuilt } from "../data/testing/snapshotFixture";
import { SnapshotKeeper } from "./snapshotKeeper";

class FakeFiles implements FilePort {
  readonly files = new Map<string, string>();
  failRead = false;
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
    if (this.files.has(path)) throw new Error("AlreadyExists");
    this.files.set(path, text);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
}

const A = { server: hexId(0x5e).toString(), user: hexId(0x0a).toString() };
const B = { server: hexId(0x5e).toString(), user: hexId(0x0b).toString() };
const pacing = { pause: () => Promise.resolve(), now: () => 0 };
const keeperOver = (files: FakeFiles) =>
  new SnapshotKeeper(slottedFileKeyValueStore(files), pacing);

describe("SnapshotKeeper", () => {
  it("reads back what it wrote, in a keeper made after a restart", async () => {
    const files = new FakeFiles();
    const built = syntheticBuilt(20, 10, 3);
    expect(await keeperOver(files).write(A.server, A.user, built)).toEqual(
      expect.any(String),
    );
    const read = await keeperOver(files).read(A.server, A.user);
    if (read.kind !== "present") throw new Error(read.kind);
    expect(read.snapshot.built.snapshot).toEqual(built.snapshot);
  });

  it("finds nothing before the first write", async () => {
    expect(
      (await keeperOver(new FakeFiles()).read(A.server, A.user)).kind,
    ).toBe("absent");
  });

  it("does not hand one account's file to another, and the next write replaces it", async () => {
    const files = new FakeFiles();
    const keeper = keeperOver(files);
    await keeper.write(A.server, A.user, syntheticBuilt(5));
    expect((await keeper.read(B.server, B.user)).kind).toBe("other");
    await keeper.write(B.server, B.user, syntheticBuilt(6));
    expect((await keeper.read(A.server, A.user)).kind).toBe("other");
    expect((await keeper.read(B.server, B.user)).kind).toBe("present");
  });

  it("ignores a file that does not read and does not throw", async () => {
    const files = new FakeFiles();
    const kv = slottedFileKeyValueStore(files);
    await kv.setItem("stationbreak.snapshot.v1", "{broken\nnot a snapshot");
    expect((await keeperOver(files).read(A.server, A.user)).kind).toBe(
      "invalid",
    );
  });

  it("a torn newest slot falls back to the whole one before it", async () => {
    const files = new FakeFiles();
    const keeper = keeperOver(files);
    const built = syntheticBuilt(5);
    await keeper.write(A.server, A.user, built);
    await keeper.write(A.server, A.user, syntheticBuilt(8));
    const slot = [...files.files.keys()].find((k) =>
      files.files.get(k)!.startsWith("2:"),
    )!;
    files.files.set(slot, files.files.get(slot)!.slice(0, 40));
    const read = await keeperOver(files).read(A.server, A.user);
    if (read.kind !== "present") throw new Error(read.kind);
    expect(read.snapshot.built.snapshot.items).toHaveLength(5);
  });

  it("a read the file system fails is failed, not absent", async () => {
    const files = new FakeFiles();
    await keeperOver(files).write(A.server, A.user, syntheticBuilt(3));
    files.failRead = true;
    expect((await keeperOver(files).read(A.server, A.user)).kind).toBe(
      "failed",
    );
  });

  it("clear deletes the file whoever it was for, and a write that began before it is dropped", async () => {
    const files = new FakeFiles();
    const keeper = keeperOver(files);
    await keeper.write(A.server, A.user, syntheticBuilt(3));
    const racing = keeper.write(A.server, A.user, syntheticBuilt(4));
    expect(await keeper.clear()).toBe(true);
    expect(await racing).toBe(false);
    expect([...files.files.keys()]).toEqual([]);
    expect((await keeper.read(A.server, A.user)).kind).toBe("absent");
    // After the clear, a new write works.
    expect(await keeper.write(A.server, A.user, syntheticBuilt(3))).toEqual(
      expect.any(String),
    );
  });

  it("a write that fails is false and leaves the earlier file", async () => {
    const files = new FakeFiles();
    const keeper = keeperOver(files);
    await keeper.write(A.server, A.user, syntheticBuilt(3));
    const failing = new SnapshotKeeper(
      {
        getItem: () => Promise.resolve(null),
        setItem: () => Promise.reject(new Error("full")),
        removeItem: () => Promise.resolve(),
      },
      pacing,
    );
    expect(await failing.write(A.server, A.user, syntheticBuilt(3))).toBe(
      false,
    );
    expect((await keeper.read(A.server, A.user)).kind).toBe("present");
  });

  it("a write cancelled while encoding is false and writes nothing", async () => {
    const files = new FakeFiles();
    let checks = 0;
    const keeper = new SnapshotKeeper(slottedFileKeyValueStore(files), {
      pause: () => Promise.resolve(),
      now: () => 0,
    });
    const writing = keeper.write(
      A.server,
      A.user,
      syntheticBuilt(500),
      () => ++checks < 3,
    );
    expect(await writing).toBe(false);
    expect(files.files.size).toBe(0);
  });
});
