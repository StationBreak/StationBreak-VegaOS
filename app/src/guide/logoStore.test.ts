// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { MediaServer, Session } from "@stationbreak/core";
import { itemId, ok } from "@stationbreak/core";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import type { FilePort } from "../platform/filePort";
import { createGuideLogos } from "./guideLogos";
import { createLogoStore } from "./logoStore";

// The logos on disk. Synthetic ids and bytes.

const ACCOUNT = "server-one|user-one";
const KEY = "0123456789abcdef0123456789abcdef|tag|h192";

/** The device's files, in memory: a write over an existing file rejects, as on the stick. */
function disk() {
  const files = new Map<string, string>();
  const port: FilePort = {
    exists: async (path) => files.has(path),
    read: async (path) => files.get(path)!,
    write: async (path, text) => {
      if (files.has(path)) throw new Error("exists");
      files.set(path, text);
    },
    remove: async (path) => {
      files.delete(path);
    },
  };
  const open = (max?: number) =>
    createLogoStore(slottedFileKeyValueStore(port), max);
  const logoFiles = () =>
    [...files.keys()].filter((p) => p.includes("stationbreak.logo.v1."));
  return { files, port, open, logoFiles };
}

const bytes = (n: number, length = 30): Uint8Array =>
  new Uint8Array(length).fill(n);

describe("createLogoStore", () => {
  it("keeps a logo for the next start, under names that carry no id, address or user", async () => {
    const d = disk();
    await d.open().put(ACCOUNT, KEY, bytes(1));
    expect(await d.open().get(ACCOUNT, KEY)).toEqual(bytes(1));
    const everything = [...d.files.entries()].flat().join("\n");
    for (const secret of ["server-one", "user-one", "0123456789abcdef0123"]) {
      expect(everything).not.toContain(secret);
    }
  });

  it("reads a torn or garbled file as a miss", async () => {
    const d = disk();
    const store = d.open();
    await store.put(ACCOUNT, KEY, bytes(1));
    const [path] = d.logoFiles();
    d.files.set(path!, d.files.get(path!)!.slice(0, -4));
    expect(await store.get(ACCOUNT, KEY)).toBeNull();
    d.files.set(path!, "not a slot");
    expect(await store.get(ACCOUNT, KEY)).toBeNull();
  });

  it("a torn index costs the newest entry and no more", async () => {
    const d = disk();
    const store = d.open();
    await store.put(ACCOUNT, "a", bytes(1));
    await store.put(ACCOUNT, "b", bytes(2));
    // The slot with the higher sequence is the newest index.
    const newest = [...d.files.keys()]
      .filter((p) => p.includes("stationbreak.logos.v1"))
      .sort(
        (x, y) => parseInt(d.files.get(y)!) - parseInt(d.files.get(x)!),
      )[0]!;
    d.files.set(newest, d.files.get(newest)!.slice(0, -3));
    expect(await d.open().get(ACCOUNT, "a")).toEqual(bytes(1));
    expect(await d.open().get(ACCOUNT, "b")).toBeNull();
  });

  it("evicts the least recently used when over its size, a read counting as a use", async () => {
    const d = disk();
    // 30 bytes are 40 base64 characters: two fit, three do not.
    const store = d.open(90);
    await store.put(ACCOUNT, "a", bytes(1));
    await store.put(ACCOUNT, "b", bytes(2));
    await store.get(ACCOUNT, "a");
    await store.put(ACCOUNT, "c", bytes(3));
    expect(await store.get(ACCOUNT, "b")).toBeNull();
    expect(await store.get(ACCOUNT, "a")).toEqual(bytes(1));
    expect(await store.get(ACCOUNT, "c")).toEqual(bytes(3));
    expect(d.logoFiles()).toHaveLength(2);
    await store.put(ACCOUNT, "too big", bytes(4, 90));
    expect(d.logoFiles()).toHaveLength(2);
  });

  it("holds one account's logos at a time, and none after a clear", async () => {
    const d = disk();
    const store = d.open();
    await store.put(ACCOUNT, "a", bytes(1));
    expect(await store.get("server-one|user-two", "a")).toBeNull();
    expect(d.logoFiles()).toHaveLength(0);
    await store.put(ACCOUNT, "a", bytes(1));
    // A clear asked for while a write is in flight still removes it.
    const writing = store.put(ACCOUNT, "b", bytes(2));
    await Promise.all([writing, store.clear()]);
    expect(d.files.size).toBe(0);
  });

  it("a clear that fails partway tries every logo and keeps the index, so the next one finishes", async () => {
    const d = disk();
    const kv = slottedFileKeyValueStore(d.port);
    let stuck = true;
    const tried: string[] = [];
    const store = createLogoStore({
      getItem: (key) => kv.getItem(key),
      setItem: (key, value) => kv.setItem(key, value),
      removeItem: (key) => {
        tried.push(key);
        return stuck && key === tried[0]
          ? Promise.reject(new Error("disk"))
          : kv.removeItem(key);
      },
    });
    await store.put(ACCOUNT, "a", bytes(1));
    await store.put(ACCOUNT, "b", bytes(2));
    await store.clear();
    expect(tried).toHaveLength(2);
    expect(d.logoFiles()).toHaveLength(1);
    // Another account is given nothing, and keeps nothing, while the first one's logo cannot be removed.
    expect(await store.get("server-one|user-two", "a")).toBeNull();
    await store.put("server-one|user-two", "c", bytes(3));
    expect(await store.get("server-one|user-two", "c")).toBeNull();
    expect(d.logoFiles()).toHaveLength(1);
    stuck = false;
    await store.clear();
    expect(d.files.size).toBe(0);
  });

  it("a clear that cannot read the index keeps it", async () => {
    const d = disk();
    const kv = slottedFileKeyValueStore(d.port);
    await d.open().put(ACCOUNT, "a", bytes(1));
    const removed: string[] = [];
    await createLogoStore({
      getItem: () => Promise.reject(new Error("disk")),
      setItem: (key, value) => kv.setItem(key, value),
      removeItem: async (key) => {
        removed.push(key);
      },
    }).clear();
    expect(removed).toEqual([]);
  });

  it("does what it is asked in order: a put after a clear is kept", async () => {
    const d = disk();
    const store = d.open();
    await store.put(ACCOUNT, "a", bytes(1));
    await Promise.all([store.clear(), store.put(ACCOUNT, "b", bytes(2))]);
    expect(await store.get(ACCOUNT, "a")).toBeNull();
    expect(await store.get(ACCOUNT, "b")).toEqual(bytes(2));
    expect(d.logoFiles()).toHaveLength(1);
  });

  it("answers a miss and keeps nothing when the files fail", async () => {
    const fail = () => Promise.reject(new Error("disk"));
    const store = createLogoStore(
      slottedFileKeyValueStore({
        exists: fail,
        read: fail,
        write: fail,
        remove: fail,
      }),
    );
    await expect(store.put(ACCOUNT, "a", bytes(1))).resolves.toBeUndefined();
    await expect(store.get(ACCOUNT, "a")).resolves.toBeNull();
    await expect(store.clear()).resolves.toBeUndefined();
  });
});

describe("the guide's logos over the disk", () => {
  // A PNG's signature and IHDR, 400 by 150.
  const PNG = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
    0, 0, 1, 144, 0, 0, 0, 150,
  ]);
  const logo = {
    owner: itemId("0123456789abcdef0123456789abcdef"),
    tag: "tag",
  };
  const held = {
    current: () =>
      ({
        server: { id: { value: "srv" } },
        userId: { value: "u1" },
      }) as unknown as Session,
  };

  it("does not write a logo that arrives after a sign-out or a switch of account", async () => {
    for (const next of [null, "u2"]) {
      let user: string | null = "u1";
      let answer: () => void = () => undefined;
      const server = {
        logo: () =>
          new Promise((resolve) => {
            answer = () => resolve(ok(PNG));
          }),
      } as unknown as Pick<MediaServer, "logo">;
      const put = jest.fn(async () => undefined);
      const store = {
        get: async () => null,
        put,
        clear: async () => undefined,
      };
      const current = () =>
        user === null
          ? null
          : ({
              server: { id: { value: "srv" } },
              userId: { value: user },
            } as unknown as Session);
      const loading = createGuideLogos(server, { current }, store).load(logo);
      await new Promise((r) => setTimeout(r, 0));
      user = next;
      answer();
      await loading;
      expect(put).not.toHaveBeenCalled();
    }
  });

  it("a later start draws from the disk with no request, and asks again for a file that no longer draws", async () => {
    const d = disk();
    const logoCall = jest.fn(async () => ok(PNG));
    const server = { logo: logoCall } as unknown as Pick<MediaServer, "logo">;
    const start = () => createGuideLogos(server, held, d.open());
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const first = await start().load(logo);
    await settle();
    expect(await start().load(logo)).toEqual(first);
    expect(logoCall).toHaveBeenCalledTimes(1);
    const [path] = d.logoFiles();
    d.files.set(path!, "1:4:AAAA");
    expect(await start().load(logo)).toEqual(first);
    expect(logoCall).toHaveBeenCalledTimes(2);
  });
});
