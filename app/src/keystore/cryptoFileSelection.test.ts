// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Which backend holds the session (docs/design/secret-store.md §4, §4b), and the crypto-file backend through the whole
// app wiring: a sign-in, a restart, a sign-out, a corrupt record, and an http sign-in that is never stored. Synthetic data.

const mockRegistryGet = jest.fn((_name: string): unknown => null);
jest.mock("@amazon-devices/keplerscript-turbomodule-api", () => ({
  TurboModuleRegistry: { get: (name: string) => mockRegistryGet(name) },
}));

import { SessionRepository } from "@stationbreak/core";
import { createAppServices } from "../composition";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_TOKEN,
  SYNTHETIC_USER,
} from "../data/testing/fakeJellyfin";
import type { KeyValueStore } from "../storage/deviceStore";
import { SESSION_STORAGE_KEY } from "./blobCodec";
import { FakeCrypto, FakeFiles } from "./cryptoFileTesting";
import { createSessionStore } from "./index";
import { KEYSTORE_CONTRACT_VERSION } from "./keystoreContract";
import { FakeNative, b64, unb64, utf8Bytes, utf8Text } from "./testing";

const KEY = SessionRepository.SESSION_KEY;
const VALUE = '{"token":"synthetic-token-0001"}';
const A = `/data/${SESSION_STORAGE_KEY}.a`;
const B = `/data/${SESSION_STORAGE_KEY}.b`;

class FakeKv implements KeyValueStore {
  readonly values = new Map<string, string>();
  async getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  async removeItem(key: string) {
    this.values.delete(key);
  }
}

function ports() {
  const crypto = new FakeCrypto();
  const files = new FakeFiles();
  return { crypto, files, ports: { crypto, files } };
}

const hasRecord = (files: FakeFiles): boolean =>
  files.files.has(A) || files.files.has(B);

describe("which backend holds the session", () => {
  it("a native keystore that is not available (NotSupportedError on the stick) falls back to the crypto-file backend", async () => {
    const native = new FakeNative();
    native.availability = {
      contract: KEYSTORE_CONTRACT_VERSION,
      status: "unavailable",
      level: "none",
    };
    const kv = new FakeKv();
    const { ports: p, files } = ports();
    const store = createSessionStore(native, kv, 1000, p);
    expect((await store.save(KEY, VALUE)).kind).toBe("success");
    expect(hasRecord(files)).toBe(true);
    expect(kv.values.size).toBe(0);
    expect(native.sealCalls).toBe(0);
    expect(await store.load(KEY)).toEqual({ kind: "success", value: VALUE });
  });

  it("no native module at all, a software-only keystore and another contract version each fall back the same way", async () => {
    const soft = new FakeNative();
    soft.availability = {
      contract: KEYSTORE_CONTRACT_VERSION,
      status: "ok",
      level: "software",
    };
    const other = new FakeNative();
    other.availability = {
      contract: KEYSTORE_CONTRACT_VERSION + 1,
      status: "ok",
      level: "tee",
    };
    for (const native of [null, soft, other]) {
      const { ports: p, files } = ports();
      const store = createSessionStore(native, new FakeKv(), 1000, p);
      expect((await store.save(KEY, VALUE)).kind).toBe("success");
      expect(hasRecord(files)).toBe(true);
    }
  });

  it("a usable native keystore is tried first and the crypto-file backend is not touched", async () => {
    const native = new FakeNative();
    const kv = new FakeKv();
    const { ports: p, files, crypto } = ports();
    const store = createSessionStore(native, kv, 1000, p);
    expect((await store.save(KEY, VALUE)).kind).toBe("success");
    expect(native.sealCalls).toBe(1);
    expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(true);
    expect(files.log).toEqual([]);
    expect(crypto.randomCalls).toBe(0);
  });

  it("with no ports either, the session is kept nowhere, as before", async () => {
    const native = new FakeNative();
    native.availability = {
      contract: KEYSTORE_CONTRACT_VERSION,
      status: "unavailable",
      level: "none",
    };
    const kv = new FakeKv();
    const store = createSessionStore(native, kv, 1000, null);
    expect((await store.save(KEY, VALUE)).kind).toBe("failure");
    expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
    expect(kv.values.size).toBe(0);
  });

  it("a probe that fails decides nothing: that call fails, and the crypto-file backend is not used for it", async () => {
    const native = new FakeNative();
    native.override.available = () => Promise.reject(new Error("failed"));
    const { ports: p, files } = ports();
    const store = createSessionStore(native, new FakeKv(), 1000, p);
    expect((await store.save(KEY, VALUE)).kind).toBe("failure");
    expect(files.log).toEqual([]);
  });
});

describe("the crypto-file backend through the app's wiring", () => {
  const unavailable = () => {
    const native = new FakeNative();
    native.availability = {
      contract: KEYSTORE_CONTRACT_VERSION,
      status: "unavailable",
      level: "none",
    };
    return native;
  };
  const input = {
    address: "https://media.example",
    username: SYNTHETIC_USER,
    password: SYNTHETIC_PASSWORD,
  };
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const launch = (
    files: FakeFiles,
    crypto: FakeCrypto,
    transport = new FakeJellyfin(),
  ) =>
    createAppServices({
      kv: new FakeKv(),
      native: unavailable(),
      cryptoFile: { crypto, files },
      transport,
      debugBuild: false,
    });
  const readable = (files: FakeFiles): boolean =>
    [...files.files.values()].some(
      (v) =>
        v.includes(SYNTHETIC_TOKEN) ||
        v.includes(b64(utf8Bytes(SYNTHETIC_TOKEN))) ||
        (/^[A-Za-z0-9+/=]+$/.test(v) &&
          utf8Text(unb64(v)).includes(SYNTHETIC_TOKEN)),
    );

  it("a sign-in is kept sealed, survives a restart, and a sign-out revokes it and wipes the key and the blob", async () => {
    const files = new FakeFiles();
    const crypto = new FakeCrypto();
    const first = launch(files, crypto);
    expect(await first.service.signIn(input)).toEqual({ ok: true });
    await settle();
    expect(hasRecord(files)).toBe(true);
    expect(readable(files)).toBe(false);

    // A restart: another launch over the same files restores it.
    const transport = new FakeJellyfin();
    const second = launch(files, crypto, transport);
    expect(await second.service.restore()).toBe(true);
    expect(second.holder.current()).not.toBeNull();

    await second.service.signOut();
    expect(transport.paths).toContain("/Sessions/Logout");
    expect(files.files.size).toBe(0);
    expect(second.holder.current()).toBeNull();
  });

  it("a sign-out whose server revoke fails still wipes the key and the blob", async () => {
    const files = new FakeFiles();
    const crypto = new FakeCrypto();
    const first = launch(files, crypto);
    await first.service.signIn(input);
    await settle();
    expect(hasRecord(files)).toBe(true);
    const transport = new FakeJellyfin();
    const realSend = transport.send.bind(transport);
    transport.send = (request) =>
      new URL(request.url).pathname === "/Sessions/Logout"
        ? Promise.resolve({ kind: "failure", why: "refused" } as const)
        : realSend(request);
    const second = launch(files, crypto, transport);
    expect(await second.service.restore()).toBe(true);
    await second.service.signOut();
    expect(files.files.size).toBe(0);
    expect(second.holder.current()).toBeNull();
  });

  it("a corrupt record at launch is signed out and wiped", async () => {
    const files = new FakeFiles();
    const crypto = new FakeCrypto();
    const first = launch(files, crypto);
    await first.service.signIn(input);
    await settle();
    const path = files.files.has(A) ? A : B;
    files.files.set(
      path,
      (files.files.get(path) as string).replace(/.$/, "x").slice(0, 40),
    );
    const second = launch(files, crypto);
    expect(await second.service.restore()).toBe(false);
    expect(second.holder.current()).toBeNull();
    expect(files.files.size).toBe(0);
  });

  it("an http session (needs the cleartext yes) is never stored", async () => {
    const files = new FakeFiles();
    const crypto = new FakeCrypto();
    const app = launch(files, crypto);
    const http = { ...input, address: "http://media.example:8096" };
    const first = await app.service.signIn(http);
    if (first.ok) throw new Error("setup: a yes is needed");
    expect(
      await app.service.signIn({
        ...http,
        cleartextConfirmation: first.cleartext,
      }),
    ).toEqual({ ok: true });
    await settle();
    expect(app.holder.current()).not.toBeNull();
    expect(files.files.size).toBe(0);
    expect(crypto.randomCalls).toBe(0);
  });

  it("a random source that fails keeps the sign-in in memory only: it is held, nothing is stored", async () => {
    const files = new FakeFiles();
    const crypto = new FakeCrypto();
    crypto.failRandom = () => Promise.reject(new Error("no random"));
    const app = launch(files, crypto);
    expect(await app.service.signIn(input)).toEqual({ ok: true });
    await settle();
    expect(app.holder.current()).not.toBeNull();
    expect(files.files.size).toBe(0);
  });
});
