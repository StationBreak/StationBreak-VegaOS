// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The lock's own two-slot file store (Opus round one on #422): a crash never leaves no value, a read that fails rejects, the backend
// cannot change under the lock, and no other code's wipe touches its files.

import {
  keyValueKidsLockStore,
  PinHasher,
  PinKidsLock,
  type KeyValuePort,
} from "@stationbreak/core";
import {
  FakeClock,
  FakePbkdf,
} from "@stationbreak/core/src/testing/kidsLockFakes";
import { FakeCrypto, FakeFiles } from "../keystore/cryptoFileTesting";
import { CryptoFileSessionStore } from "../keystore/cryptoFileStore";
import { LibrarySelectionSetting } from "../libraries/librarySelection";
import { fileKeyValueStore } from "../storage/fileKeyValueStore";
import { SessionRepository } from "@stationbreak/core";
import { kidsLockKeyValueStore } from "./kidsLockPlatform";
import { slottedFileKeyValueStore } from "./slottedFileStore";

const slotPaths = (key: string): string[] => [
  `/data/${key}.ks0`,
  `/data/${key}.ks1`,
];
const K = "stationbreak.kidslock.v1";

describe("the two-slot store", () => {
  it("reads back what was written, and nothing when nothing was", async () => {
    const files = new FakeFiles();
    const kv = slottedFileKeyValueStore(files);
    expect(await kv.getItem(K)).toBeNull();
    await kv.setItem(K, "one");
    expect(await kv.getItem(K)).toBe("one");
    await kv.setItem(K, "two");
    await kv.setItem(K, "three");
    expect(await kv.getItem(K)).toBe("three");
    expect([...files.files.keys()].sort()).toEqual(slotPaths(K));
  });

  it("a write goes to the slot that does NOT hold the newest value, which is never touched", async () => {
    const files = new FakeFiles();
    const kv = slottedFileKeyValueStore(files);
    await kv.setItem(K, "one");
    await kv.setItem(K, "two");
    files.log.length = 0;
    await kv.setItem(K, "three");
    const written = files.log.filter(
      (l) => l.startsWith("write ") || l.startsWith("remove "),
    );
    expect(written).toEqual([
      `remove ${slotPaths(K)[0]}`,
      `write ${slotPaths(K)[0]}`,
    ]);
  });

  it("a write that fails, or tears, in any way leaves the previous value (a crash never leaves no record)", async () => {
    for (const fault of [
      "failWrite",
      "tear",
      "failRemove",
      "tearShort",
    ] as const) {
      const files = new FakeFiles();
      const kv = slottedFileKeyValueStore(files);
      await kv.setItem(K, "one");
      await kv.setItem(K, "two");
      const target = slotPaths(K)[0]!; // the slot of "one": the next write goes there
      if (fault === "failWrite") files.failWrite.add(target);
      if (fault === "tear") files.tearWrite.set(target, 6);
      if (fault === "tearShort") files.tearWrite.set(target, 0);
      if (fault === "failRemove") files.failRemove.add(target);
      await kv.setItem(K, "three").catch(() => undefined);
      expect(await kv.getItem(K)).toBe("two");
    }
  });

  it("a first write that tears reads as nothing stored, not as a value", async () => {
    const files = new FakeFiles();
    files.tearWrite.set(slotPaths(K)[0]!, 8);
    const kv = slottedFileKeyValueStore(files);
    await kv.setItem(K, "one-long-value");
    expect(await kv.getItem(K)).toBeNull();
  });

  it("a slot whose length does not match is ignored, and the higher sequence wins", async () => {
    const files = new FakeFiles();
    files.files.set(slotPaths(K)[0]!, "5:3:abc");
    files.files.set(slotPaths(K)[1]!, "6:9:abc");
    expect(await slottedFileKeyValueStore(files).getItem(K)).toBe("abc");
    files.files.set(slotPaths(K)[1]!, "6:3:xyz");
    expect(await slottedFileKeyValueStore(files).getItem(K)).toBe("xyz");
    files.files.set(slotPaths(K)[1]!, "0:3:xyz");
    expect(await slottedFileKeyValueStore(files).getItem(K)).toBe("abc");
  });

  it("a read that fails rejects (MUST 1), never reads as nothing", async () => {
    const files = new FakeFiles();
    const kv = slottedFileKeyValueStore(files);
    await kv.setItem(K, "one");
    files.failRead.add(slotPaths(K)[0]!);
    await expect(kv.getItem(K)).rejects.toThrow();
    files.failRead.clear();
    files.failExists.add(slotPaths(K)[1]!);
    await expect(kv.getItem(K)).rejects.toThrow();
  });

  it("removes both slots, and refuses a key that is not a plain name", async () => {
    const files = new FakeFiles();
    const kv = slottedFileKeyValueStore(files);
    await kv.setItem(K, "one");
    await kv.setItem(K, "two");
    await kv.removeItem(K);
    expect(files.files.size).toBe(0);
    for (const bad of ["", "../x", "a/b", ".hidden", "a..b"])
      await expect(kv.getItem(bad)).rejects.toThrow();
  });

  it("refuses a write whose sequence no longer fits the slot pattern, and keeps the old value", async () => {
    const files = new FakeFiles();
    files.files.set(slotPaths(K)[0]!, "999999999999999:3:old");
    const kv = slottedFileKeyValueStore(files);
    await expect(kv.setItem(K, "new")).rejects.toThrow("sequence exhausted");
    expect(await kv.getItem(K)).toBe("old");
  });

  it("takes calls on one key in turn", async () => {
    const files = new FakeFiles();
    const kv = slottedFileKeyValueStore(files);
    await Promise.all([
      kv.setItem(K, "a"),
      kv.setItem(K, "b"),
      kv.setItem(K, "c"),
    ]);
    expect(await kv.getItem(K)).toBe("c");
  });
});

describe("the backend cannot change under the lock (the BLOCK)", () => {
  const lockOver = (kv: KeyValuePort): PinKidsLock =>
    new PinKidsLock(
      keyValueKidsLockStore(kv),
      new FakeClock(),
      new PinHasher(new FakePbkdf()),
    );

  it("a lock armed in files reads UNREADABLE, not off, when the store is gone, and reads normally again with the files back", async () => {
    const files = new FakeFiles();
    const armed = lockOver(kidsLockKeyValueStore(files));
    expect(await armed.setPin("1234")).toEqual({ kind: "ok" });
    expect(await armed.enable()).toBe(true);
    const gone = lockOver(kidsLockKeyValueStore(null));
    expect(await gone.load()).toEqual({
      kind: "known",
      state: { enabled: true, cap: "kids", pinSet: false },
    });
    expect(await gone.setPin("5678")).toEqual({ kind: "alreadySet" });
    expect(await gone.verify("1234")).toEqual({ kind: "unavailable" });
    const back = lockOver(kidsLockKeyValueStore(files));
    expect(await back.load()).toEqual({
      kind: "known",
      state: { enabled: true, cap: "kids", pinSet: true },
    });
  });

  it("a different, empty backend reads as never used, which is why there is only one: no device store, no fallback, in the lock's wiring", () => {
    const fs = jest.requireActual<{
      readFileSync(f: string, e: "utf8"): string;
    }>("fs");
    const text = fs
      .readFileSync(__dirname + "/kidsLockPlatform.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(text).not.toMatch(/DEVICE_STORE|deviceStore|AsyncStorage/);
  });
});

describe("no other wipe touches the lock's files (MUST 2, run for real)", () => {
  it("a sign-out, a clear and a removal of every other store's keys leave both slots of both keys", async () => {
    const files = new FakeFiles();
    const kids = slottedFileKeyValueStore(files);
    const ARMED = "stationbreak.kidslock.armed";
    await kids.setItem(K, "record");
    await kids.setItem(ARMED, "1");
    await kids.setItem(K, "record2");
    const before = new Map(files.files);
    expect(before.size).toBe(3);

    const kv = fileKeyValueStore(files);
    const secrets = new CryptoFileSessionStore(new FakeCrypto(), files, kv);
    const key = SessionRepository.SESSION_KEY;
    await secrets.save(key, "{}");
    expect((await secrets.clear(key)).kind).toBe("success");
    await new LibrarySelectionSetting(kv).clear();
    // Even a removal by the lock's own key names, through the plain store, takes a different file (".kv", not ".ks0").
    await kv.removeItem(K);
    await kv.removeItem(ARMED);

    for (const [path, text] of before) expect(files.files.get(path)).toBe(text);
    expect(await kids.getItem(K)).toBe("record2");
    expect(await kids.getItem(ARMED)).toBe("1");
  });
});

describe("one lock per run", () => {
  it("a second call with a different report throws; the same one, or none, gives the same lock", () => {
    jest.isolateModules(() => {
      const { createKidsLock } =
        require("./kidsLockPlatform") as typeof import("./kidsLockPlatform");
      const report = (): void => undefined;
      const lock = createKidsLock(report);
      expect(createKidsLock(report)).toBe(lock);
      expect(createKidsLock()).toBe(lock);
      expect(() => createKidsLock(() => undefined)).toThrow("different report");
    });
  });
  it("createKidsLock gives the same lock every time", () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { createKidsLock } =
        require("./kidsLockPlatform") as typeof import("./kidsLockPlatform");
      expect(createKidsLock()).toBe(createKidsLock());
    });
  });
});
