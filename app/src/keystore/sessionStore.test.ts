// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The session's store (docs/design/secret-store.md §2, §4, §5) against a fake native module that really seals:
// AES-256-GCM from Node's crypto, so a flipped byte or a changed AAD is refused as the device would. Synthetic values
// only.

const mockRegistryGet = jest.fn((_name: string): unknown => null);
jest.mock("@amazon-devices/keplerscript-turbomodule-api", () => ({
  TurboModuleRegistry: { get: (name: string) => mockRegistryGet(name) },
}));

import { SessionRepository } from "@stationbreak/core";
import type { KeyValueStore } from "../storage/deviceStore";
import { aad, base64FromBytes, SESSION_STORAGE_KEY } from "./blobCodec";
import { createSessionStore, findKeystoreNative } from "./index";
import {
  KEYSTORE_CONTRACT_VERSION,
  KEYSTORE_METHODS,
  KEYSTORE_MODULE_NAME,
} from "./keystoreContract";
import { KeystoreCalls, type SealedBytes } from "./nativeKeystore";
import { b64, FakeNative, reject, unb64, utf8Bytes, utf8Text } from "./testing";

const KEY = SessionRepository.SESSION_KEY;
const TOKEN = "synthetic-token-0001";
const VALUE = `{"token":"${TOKEN}"}`;

const decodesToToken = (text: string) => utf8Text(unb64(text)).includes(TOKEN);

/** A key-value store that records every write. */
class FakeKv implements KeyValueStore {
  readonly values = new Map<string, string>();
  readonly written: string[] = [];
  getCalls = 0;
  failSet = false;
  failRemove = false;

  async getItem(key: string) {
    this.getCalls++;
    return this.values.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    if (this.failSet) throw new Error("synthetic");
    this.written.push(value);
    this.values.set(key, value);
  }
  async removeItem(key: string) {
    if (this.failRemove) throw new Error("synthetic");
    this.values.delete(key);
  }
}

function setup(native: FakeNative | null = new FakeNative(), timeoutMs = 50) {
  const kv = new FakeKv();
  const store = createSessionStore(native, kv, { timeoutMs });
  return { native, kv, store };
}

function present(native: FakeNative | null): FakeNative {
  if (native === null) throw new Error("setup");
  return native;
}

/** Whether `text` (a stored value) holds the token in any encoding a careless write would use. */
function leaks(text: string): boolean {
  return (
    text.includes(TOKEN) ||
    text.includes(b64(utf8Bytes(TOKEN))) ||
    decodesToToken(text)
  );
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("the native module's TS side", () => {
  it("asks the registry for the contract's module name, and is null without it", () => {
    expect(findKeystoreNative()).toBeNull();
    expect(mockRegistryGet).toHaveBeenCalledWith(KEYSTORE_MODULE_NAME);
  });

  it("is null when the registry throws", () => {
    mockRegistryGet.mockImplementationOnce(() => {
      throw new Error("synthetic");
    });
    expect(findKeystoreNative()).toBeNull();
  });

  it("the spec has every method the contract names", () => {
    const native = new FakeNative() as unknown as Record<string, unknown>;
    for (const method of KEYSTORE_METHODS) {
      expect(typeof native[method]).toBe("function");
    }
  });

  it("a call that never settles is failed after the timeout, and a late rejection is caught (never unhandled)", async () => {
    const unhandled = jest.fn();
    const proc = (
      globalThis as unknown as {
        process: {
          on(e: string, f: (...a: unknown[]) => void): void;
          off(e: string, f: (...a: unknown[]) => void): void;
        };
      }
    ).process;
    proc.on("unhandledRejection", unhandled);
    try {
      const native = new FakeNative();
      let fail: (e: Error) => void = () => undefined;
      native.open = () =>
        new Promise<string>((_resolve, rejectLate) => {
          fail = rejectLate;
        });
      const calls = new KeystoreCalls(native, 5);
      expect(await calls.open("", "", "")).toEqual({
        kind: "error",
        code: "failed",
      });
      fail(new Error("badTag"));
      await flush();
      await flush();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      proc.off("unhandledRejection", unhandled);
    }
  });

  it("only a message that is exactly a contract code is kept; anything else is failed", async () => {
    const native = new FakeNative();
    const calls = new KeystoreCalls(native, 50);
    native.override.deleteKey = () => reject("keyMissing");
    expect(await calls.deleteKey()).toEqual({
      kind: "error",
      code: "keyMissing",
    });
    native.override.deleteKey = () => reject("keyMissing: more text");
    expect(await calls.deleteKey()).toEqual({ kind: "error", code: "failed" });
    native.override.deleteKey = () => Promise.reject("keyMissing");
    expect(await calls.deleteKey()).toEqual({ kind: "error", code: "failed" });
  });

  it("the fake refuses a blob opened with another key name's AAD, as GCM does", async () => {
    const native = new FakeNative();
    const sealed = await native.seal(
      base64FromBytes(new Uint8Array([1, 2, 3])),
      base64FromBytes(aad("session")),
    );
    await expect(
      native.open(sealed.ivB64, sealed.ctB64, base64FromBytes(aad("other"))),
    ).rejects.toThrow("badTag");
  });
});

describe("the keystore store", () => {
  it("round-trips a value", async () => {
    const { store } = setup();
    expect(await store.save(KEY, VALUE)).toEqual({
      kind: "success",
      value: undefined,
    });
    expect(await store.load(KEY)).toEqual({ kind: "success", value: VALUE });
  });

  it("writes only ciphertext: nothing stored holds the token, its base64 or its UTF-8 bytes", async () => {
    const { store, kv } = setup();
    await store.save(KEY, VALUE);
    expect(kv.written).toHaveLength(1);
    for (const text of kv.written) expect(leaks(text)).toBe(false);
    expect([...kv.values.keys()]).toEqual([SESSION_STORAGE_KEY]);
  });

  it("any other key name fails, and touches nothing", async () => {
    const { store, kv, native } = setup();
    expect((await store.save("device_id", "x")).kind).toBe("failure");
    expect((await store.load("device_id")).kind).toBe("failure");
    expect((await store.clear("device_id")).kind).toBe("failure");
    expect(kv.written).toEqual([]);
    expect(present(native).sealCalls).toBe(0);
  });

  it("a save that creates the key deletes the leftover blob first", async () => {
    const { store, kv, native } = setup();
    kv.values.set(SESSION_STORAGE_KEY, "bGVmdG92ZXI=");
    kv.failSet = true;
    expect((await store.save(KEY, VALUE)).kind).toBe("failure");
    expect(present(native).key).not.toBeNull();
    expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
  });

  it("a load with no blob makes no key call", async () => {
    const { store, native } = setup();
    expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
    expect(present(native).openCalls).toBe(0);
    expect(present(native).sealCalls).toBe(0);
  });

  it.each([
    ["not base64", "not base64!"],
    [
      "of a wrong version",
      b64(Uint8Array.from([2, 12, ...new Array<number>(28).fill(0)])),
    ],
    ["too short", b64(Uint8Array.from([1, 12, 0, 0]))],
  ])("a blob that is %s is deleted, and the key kept", async (_l, text) => {
    const { store, kv, native } = setup();
    await store.save(KEY, VALUE);
    kv.values.set(SESSION_STORAGE_KEY, text);
    expect((await store.load(KEY)).kind).toBe("failure");
    expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
    expect(present(native).key).not.toBeNull();
  });

  it("a flipped ciphertext byte is badTag: the blob is deleted, the key kept", async () => {
    const { store, kv, native } = setup();
    await store.save(KEY, VALUE);
    const blob = unb64(kv.values.get(SESSION_STORAGE_KEY) as string);
    blob[blob.length - 1] ^= 1;
    kv.values.set(SESSION_STORAGE_KEY, b64(blob));
    expect((await store.load(KEY)).kind).toBe("failure");
    expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
    expect(present(native).key).not.toBeNull();
  });

  it.each(["keyMissing", "keyInvalid"])(
    "%s on open deletes the key and the blob",
    async (code) => {
      const { store, kv, native } = setup();
      await store.save(KEY, VALUE);
      present(native).override.open = () => reject(code);
      expect((await store.load(KEY)).kind).toBe("failure");
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
      expect(present(native).deleteKeyCalls).toBe(1);
    },
  );

  it("keyInvalid on seal deletes the key and the blob, and writes nothing", async () => {
    const { store, kv, native } = setup();
    await store.save(KEY, VALUE);
    present(native).override.seal = () => reject("keyInvalid");
    const before = kv.written.length;
    expect((await store.save(KEY, VALUE)).kind).toBe("failure");
    expect(kv.written.length).toBe(before);
    expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
    expect(present(native).deleteKeyCalls).toBe(1);
  });

  it.each(["failed", "unavailable", "something else"])(
    "%s deletes nothing, on every method",
    async (code) => {
      const { store, kv, native } = setup();
      await store.save(KEY, VALUE);
      const blob = kv.values.get(SESSION_STORAGE_KEY);
      present(native).override.open = () => reject(code);
      present(native).override.seal = () => reject(code);
      expect((await store.load(KEY)).kind).toBe("failure");
      expect((await store.save(KEY, "other")).kind).toBe("failure");
      expect(kv.values.get(SESSION_STORAGE_KEY)).toBe(blob);
      expect(present(native).deleteKeyCalls).toBe(0);
      expect(present(native).key).not.toBeNull();
    },
  );

  it("a key-value write that fails is a failure", async () => {
    const { store, kv } = setup();
    kv.failSet = true;
    expect((await store.save(KEY, VALUE)).kind).toBe("failure");
  });

  it("clear removes the blob; a failed removal deletes the key instead", async () => {
    const { store, kv, native } = setup();
    await store.save(KEY, VALUE);
    expect((await store.clear(KEY)).kind).toBe("success");
    expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);

    await store.save(KEY, VALUE);
    kv.failRemove = true;
    expect((await store.clear(KEY)).kind).toBe("failure");
    expect(present(native).deleteKeyCalls).toBe(1);
    expect(present(native).key).toBeNull();
  });

  it("a seal that times out writes nothing, and its late answer never reaches the key-value store", async () => {
    const { store, kv, native } = setup();
    await store.load(KEY); // decide first
    let late: (v: SealedBytes) => void = () => undefined;
    present(native).seal = () =>
      new Promise<SealedBytes>((resolve) => {
        late = resolve;
      });
    expect((await store.save(KEY, VALUE)).kind).toBe("failure");
    late({
      ivB64: b64(new Uint8Array(12)),
      ctB64: b64(new Uint8Array(16)),
      created: false,
    });
    await flush();
    expect(kv.written).toEqual([]);
  });

  it("no call throws, even when the module throws synchronously", async () => {
    const { store, native } = setup();
    await store.load(KEY);
    present(native).seal = () => {
      throw new Error("synthetic");
    };
    await expect(store.save(KEY, VALUE)).resolves.toEqual({ kind: "failure" });
  });

  it("an error whose message holds the token reaches no result, console call or storage", async () => {
    const { store, kv, native } = setup();
    const consoleLines: string[] = [];
    const spies = (["log", "warn", "error", "info", "debug"] as const).map(
      (name) =>
        jest.spyOn(console, name).mockImplementation((...args: unknown[]) => {
          consoleLines.push(args.map(String).join(" "));
        }),
    );
    try {
      await store.save(KEY, VALUE);
      const poison = () =>
        Promise.reject(new Error(`synthetic failure ${TOKEN}`));
      present(native).override.open = poison;
      present(native).override.seal = poison;
      present(native).override.deleteKey = poison;
      kv.failRemove = true;
      const results = [
        await store.load(KEY),
        await store.save(KEY, VALUE),
        await store.clear(KEY),
      ];
      for (const r of results) expect(JSON.stringify(r)).not.toContain(TOKEN);
      for (const line of consoleLines) expect(line).not.toContain(TOKEN);
      for (const text of kv.written) expect(leaks(text)).toBe(false);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});

describe("selection", () => {
  it("concurrent first calls decide once", async () => {
    const { store, native } = setup();
    await Promise.all([
      store.load(KEY),
      store.load(KEY),
      store.save(KEY, VALUE),
    ]);
    expect(present(native).availableCalls).toBe(1);
  });

  it("a missing module is the fallback, said through console.error", async () => {
    const error = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const { store, kv } = setup(null);
      expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
      expect(error).toHaveBeenCalledWith(
        "[sb-debug] keystore:module-missing kind=absent",
      );
      expect(kv.getCalls).toBe(0);
    } finally {
      error.mockRestore();
    }
  });

  it("another contract version is treated as a missing module", async () => {
    const error = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const native = new FakeNative();
      native.availability = { ...native.availability, contract: 99 };
      const { store } = setup(native);
      expect(await store.save(KEY, VALUE)).toEqual({ kind: "failure" });
      expect(native.sealCalls).toBe(0);
      expect(error).toHaveBeenCalledWith(
        "[sb-debug] keystore:module-missing kind=contract",
      );
    } finally {
      error.mockRestore();
    }
  });

  it("a failed or timed-out probe is not cached: the next call probes again", async () => {
    const native = new FakeNative();
    native.override.available = () => reject("failed");
    const { store } = setup(native);
    expect((await store.load(KEY)).kind).toBe("failure");
    delete native.override.available;
    native.available = () => new Promise(() => undefined); // never settles
    expect((await store.load(KEY)).kind).toBe("failure");
    native.available = FakeNative.prototype.available.bind(native);
    expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
    expect(native.availableCalls).toBe(2);
  });

  it("unavailable is cached, and the trace says why", async () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      const native = new FakeNative();
      native.availability = {
        contract: KEYSTORE_CONTRACT_VERSION,
        status: "unavailable",
        level: "software",
      };
      const { store } = setup(native);
      await store.load(KEY);
      await store.load(KEY);
      expect(native.availableCalls).toBe(1);
      expect(log).toHaveBeenCalledWith(
        "[sb-debug] keystore:unavailable kind=software-refused",
      );
    } finally {
      log.mockRestore();
    }
  });

  it.each([
    ["software", "software-refused"],
    ["hsm", "unknown-level"],
    ["", "unknown-level"],
  ])(
    "an ok keystore at level %j is not used: the fallback, traced %s",
    async (level, word) => {
      const log = jest
        .spyOn(console, "log")
        .mockImplementation(() => undefined);
      try {
        const native = new FakeNative();
        native.availability = {
          contract: KEYSTORE_CONTRACT_VERSION,
          status: "ok",
          level,
        };
        const { store, kv } = setup(native);
        expect(await store.save(KEY, VALUE)).toEqual({ kind: "failure" });
        expect(native.sealCalls).toBe(0);
        expect(kv.written).toEqual([]);
        expect(log).toHaveBeenCalledWith(
          `[sb-debug] keystore:unavailable kind=${word}`,
        );
      } finally {
        log.mockRestore();
      }
    },
  );

  it("an ok keystore at the TEE level is used", async () => {
    const { store, native } = setup();
    expect((await store.save(KEY, VALUE)).kind).toBe("success");
    expect(present(native).sealCalls).toBe(1);
  });

  describe("the fallback", () => {
    const DEVICE_ID_KEY = "stationbreak.device_id";

    function fallback() {
      const native = new FakeNative();
      native.availability = {
        contract: KEYSTORE_CONTRACT_VERSION,
        status: "unavailable",
        level: "none",
      };
      const result = setup(native);
      result.kv.values.set(SESSION_STORAGE_KEY, "b2xkZXIgYmxvYg==");
      result.kv.values.set(DEVICE_ID_KEY, "synthetic-device");
      return result;
    }

    it("never reads the blob, and a load removes nothing", async () => {
      const { store, kv } = fallback();
      expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
      expect(kv.getCalls).toBe(0);
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(true);
    });

    it("a save keeps no copy, reports not stored, and removes the old ciphertext", async () => {
      const { store, kv } = fallback();
      expect(await store.save(KEY, VALUE)).toEqual({ kind: "failure" });
      expect(kv.written).toEqual([]);
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
      expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
    });

    it("a clear removes the old ciphertext", async () => {
      const { store, kv } = fallback();
      expect((await store.clear(KEY)).kind).toBe("success");
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
    });

    it("never touches the device ID", async () => {
      const { store, kv } = fallback();
      await store.load(KEY);
      await store.save(KEY, VALUE);
      await store.clear(KEY);
      expect(kv.values.get(DEVICE_ID_KEY)).toBe("synthetic-device");
    });

    it("a transient probe removes nothing", async () => {
      const native = new FakeNative();
      native.override.available = () => reject("failed");
      const { store, kv } = setup(native);
      kv.values.set(SESSION_STORAGE_KEY, "b2xkZXIgYmxvYg==");
      await store.load(KEY);
      await store.save(KEY, VALUE);
      await store.clear(KEY);
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(true);
    });
  });
});
