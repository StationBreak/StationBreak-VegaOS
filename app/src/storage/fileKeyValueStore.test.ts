import type { FilePort } from "../keystore/cryptoFileStore";
import { storageKeyFor } from "../keystore/blobCodec";
import { pathOf } from "../keystore/cryptoFileStore";
import { fileKeyValueStore } from "./fileKeyValueStore";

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
  // The platform: writing over an existing file rejects (AlreadyExists), as on the stick.
  async write(path: string, text: string) {
    if (this.files.has(path)) throw new Error("AlreadyExists");
    this.files.set(path, text);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
}

describe("fileKeyValueStore", () => {
  it("keeps a value across a new store over the same files", async () => {
    const files = new FakeFiles();
    await fileKeyValueStore(files).setItem("stationbreak.libraries.v1", "x");
    expect(
      await fileKeyValueStore(files).getItem("stationbreak.libraries.v1"),
    ).toBe("x");
  });

  it("reads null for a key never written, and a replaced value reads as the new one", async () => {
    const store = fileKeyValueStore(new FakeFiles());
    expect(await store.getItem("a.b")).toBeNull();
    await store.setItem("a.b", "one");
    await store.setItem("a.b", "two");
    expect(await store.getItem("a.b")).toBe("two");
  });

  it("saving the same key twice keeps the second value, across a new store too", async () => {
    const files = new FakeFiles();
    const store = fileKeyValueStore(files);
    await store.setItem("a.b", "one");
    await store.setItem("a.b", "two");
    expect(await fileKeyValueStore(files).getItem("a.b")).toBe("two");
  });

  it("a removal that fails makes the save reject, never succeed silently", async () => {
    const files = new FakeFiles();
    const store = fileKeyValueStore(files);
    await store.setItem("a.b", "one");
    files.remove = () => Promise.reject(new Error("io"));
    await expect(store.setItem("a.b", "two")).rejects.toThrow();
    expect(await store.getItem("a.b")).toBe("one");
  });

  it("removes a value, and removing a missing one is fine", async () => {
    const store = fileKeyValueStore(new FakeFiles());
    await store.setItem("a.b", "one");
    await store.removeItem("a.b");
    await store.removeItem("a.b");
    expect(await store.getItem("a.b")).toBeNull();
  });

  it("a read that fails on an existing file rejects (not null: the caller must not take it for nothing stored)", async () => {
    const files = new FakeFiles();
    const store = fileKeyValueStore(files);
    await store.setItem("a.b", "one");
    files.read = () => Promise.reject(new Error("io"));
    await expect(store.getItem("a.b")).rejects.toThrow();
  });

  it("refuses a key that is not a plain word with dots (no path can be built from it)", async () => {
    const store = fileKeyValueStore(new FakeFiles());
    await expect(store.setItem("../x", "v")).rejects.toThrow();
    await expect(store.getItem("a/b")).rejects.toThrow();
    await expect(store.removeItem("")).rejects.toThrow();
  });

  it("never collides with the crypto-file store's slot files", async () => {
    const files = new FakeFiles();
    await fileKeyValueStore(files).setItem("stationbreak.session.v1", "v");
    expect([...files.files.keys()].every((p) => p.endsWith(".kv"))).toBe(true);
  });

  it("no key's file is one of the session store's real slot files", async () => {
    const sessionKey = storageKeyFor("session");
    if (sessionKey === null) throw new Error("no session key");
    const slots = [pathOf(sessionKey, "a"), pathOf(sessionKey, "b")];
    const files = new FakeFiles();
    const store = fileKeyValueStore(files);
    // The session's own storage key, and the other keys the app keeps, as the store would name them.
    for (const key of [
      sessionKey,
      "stationbreak.libraries.v1",
      "stationbreak.server.v1",
      "stationbreak.device_id",
    ]) {
      await store.setItem(key, "v");
    }
    for (const path of files.files.keys()) expect(slots).not.toContain(path);
  });
});
