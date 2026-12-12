import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import type { FilePort } from "../platform/filePort";
import { LineupFileStore, lineupFileKey } from "./lineupFileStore";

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

const SERVER = "a".repeat(32);
const USER = "b".repeat(32);

function storeOver(files: FilePort = new FakeFiles()) {
  return new LineupFileStore(slottedFileKeyValueStore(files));
}

describe("LineupFileStore", () => {
  it("keys a file by server and user, and gives none to an id that is not a planner id", () => {
    expect(lineupFileKey(SERVER, USER)).toBe(
      `stationbreak.lineup.v1.${SERVER}.${USER}`,
    );
    expect(lineupFileKey("Server", USER)).toBeNull();
  });

  it("reads absent, then what was saved, across a new store over the same files", async () => {
    const files = new FakeFiles();
    expect(await storeOver(files).load(SERVER, USER)).toEqual({
      kind: "absent",
    });
    expect(await storeOver(files).save(SERVER, USER, '{"a":1}')).toBe(true);
    expect(await storeOver(files).load(SERVER, USER)).toEqual({
      kind: "present",
      text: '{"a":1}',
    });
  });

  it("a read the file system fails is failed, never absent", async () => {
    const files = new FakeFiles();
    const store = storeOver(files);
    await store.save(SERVER, USER, "x");
    files.failRead = true;
    expect(await store.load(SERVER, USER)).toEqual({ kind: "failed" });
  });

  it("a save of an id that is not a planner id, or of a file over 1 MiB, is refused", async () => {
    const store = storeOver();
    expect(await store.save("x", USER, "{}")).toBe(false);
    expect(await store.save(SERVER, USER, "x".repeat(1024 * 1024 + 1))).toBe(
      false,
    );
    expect(await store.load(SERVER, USER)).toEqual({ kind: "absent" });
  });

  it("a stored file over 1 MiB reads as failed, so nothing rebuilds over it", async () => {
    const kv = slottedFileKeyValueStore(new FakeFiles());
    await kv.setItem(lineupFileKey(SERVER, USER)!, "x".repeat(1024 * 1024 + 1));
    expect(await new LineupFileStore(kv).load(SERVER, USER)).toEqual({
      kind: "failed",
    });
  });

  it("sets an unreadable file aside (a copy, then the file is gone), the first copies kept", async () => {
    const store = storeOver();
    await store.save(SERVER, USER, "bad1");
    expect(await store.setAside(SERVER, USER, "bad1")).toBe(true);
    expect(await store.load(SERVER, USER)).toEqual({ kind: "absent" });
    for (const bad of ["bad2", "bad3", "bad4", "bad5"]) {
      await store.save(SERVER, USER, bad);
      expect(await store.setAside(SERVER, USER, bad)).toBe(true);
    }
    // Three slots: the first two stay, the last is replaced by the newest.
    expect(await store.asideCopies(SERVER, USER)).toEqual([
      "bad1",
      "bad2",
      "bad5",
    ]);
  });

  it("an aside that cannot be written leaves the file where it is", async () => {
    const files = new FakeFiles();
    const store = storeOver(files);
    await store.save(SERVER, USER, "bad");
    files.write = () => Promise.reject(new Error("full"));
    expect(await store.setAside(SERVER, USER, "bad")).toBe(false);
    files.write = FakeFiles.prototype.write.bind(files);
    expect(await store.load(SERVER, USER)).toEqual({
      kind: "present",
      text: "bad",
    });
  });

  it("keeps an upgrade copy once: the first one written stays", async () => {
    const store = storeOver();
    await store.save(SERVER, USER, "v3 file");
    expect(await store.keepCopy(SERVER, USER, "v3-to5")).toBe(true);
    await store.save(SERVER, USER, "other");
    expect(await store.keepCopy(SERVER, USER, "v3-to5")).toBe(true);
    expect(await store.copy(SERVER, USER, "v3-to5")).toBe("v3 file");
    expect(await store.keepCopy(SERVER, USER, "../x")).toBe(false);
  });

  it("forgets the file with its copies and asides, and nothing of another account", async () => {
    const store = storeOver();
    const other = "c".repeat(32);
    await store.save(SERVER, USER, "mine");
    await store.keepCopy(SERVER, USER, "v3-to5");
    await store.setAside(SERVER, USER, "bad");
    await store.save(SERVER, other, "theirs");
    expect(await store.forget(SERVER, USER)).toBe(true);
    expect(await store.load(SERVER, USER)).toEqual({ kind: "absent" });
    expect(await store.copy(SERVER, USER, "v3-to5")).toBeNull();
    expect(await store.asideCopies(SERVER, USER)).toEqual([]);
    expect(await store.load(SERVER, other)).toEqual({
      kind: "present",
      text: "theirs",
    });
  });
});
