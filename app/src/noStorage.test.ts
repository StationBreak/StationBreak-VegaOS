import { ALL_LIBRARIES } from "./libraries/librarySelection";
// Node's `fs` and `path` are used through `requireActual`, so the app's type-check does not pull in Node's globals.
declare const __dirname: string;
interface Dirent {
  name: string;
  isDirectory(): boolean;
}
const fs = jest.requireActual<{
  readdirSync(dir: string, o: { withFileTypes: true }): Dirent[];
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");
const path = jest.requireActual<{
  join(...parts: string[]): string;
  basename(p: string): string;
  relative(from: string, to: string): string;
}>("path");

const mockRegistryGet = jest.fn((_name: string): unknown => null);
jest.mock("@amazon-devices/keplerscript-turbomodule-api", () => ({
  TurboModuleRegistry: { get: (name: string) => mockRegistryGet(name) },
}));

import { createAppServices } from "./composition";
import { ServerLineupSource } from "./data/serverSource";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_TOKEN,
  SYNTHETIC_USER,
} from "./data/testing/fakeJellyfin";
import { SessionRepository } from "@stationbreak/core";
import { aad, decodeBlob, SESSION_STORAGE_KEY } from "./keystore/blobCodec";
import {
  b64,
  FakeNative,
  holdsSecret,
  unb64,
  utf8Bytes,
  utf8Text,
} from "./keystore/testing";
import { DEVICE_ID_STORAGE_KEY } from "./session/deviceIdStore";
import type { KeyValueStore } from "./storage/deviceStore";

// Where the token may go (issue #60, docs/design/secret-store.md §6): into the device's key-value store only sealed,
// and only through the session store. Two checks: a whole sign-in, load and sign-out writes no plaintext token anywhere
// and calls no storage API directly, and only the device store's file even names one.

const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
const mockRemoveItem = jest.fn();
const mockMultiSet = jest.fn();
jest.mock(
  "@react-native-async-storage/async-storage",
  () => ({
    __esModule: true,
    default: {
      getItem: mockGetItem,
      setItem: mockSetItem,
      removeItem: mockRemoveItem,
      multiSet: mockMultiSet,
    },
  }),
  { virtual: true },
);

/** A key-value store standing in for the device's, recording every write. */
class SpyKv implements KeyValueStore {
  readonly values = new Map<string, string>();
  readonly writes: [string, string][] = [];
  async getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    this.writes.push([key, value]);
    this.values.set(key, value);
  }
  async removeItem(key: string) {
    this.values.delete(key);
  }
}

/** Whether `value` holds the sign-in password in any spelling (`holdsSecret`). */
const holdsPassword = (value: string): boolean =>
  holdsSecret(value, SYNTHETIC_PASSWORD);

function holdsToken(value: string): boolean {
  return (
    value.includes(SYNTHETIC_TOKEN) ||
    value.includes(b64(utf8Bytes(SYNTHETIC_TOKEN))) ||
    utf8Text(unb64(value)).includes(SYNTHETIC_TOKEN)
  );
}

describe("no plaintext storage", () => {
  it("a sign-in, a load and a sign-out write the token only sealed, and call no storage API directly", async () => {
    const webStorage = {
      getItem: jest.fn(),
      setItem: jest.fn(),
      removeItem: jest.fn(),
      clear: jest.fn(),
    };
    const g = globalThis;
    const names = ["localStorage", "sessionStorage"] as const;
    const before = names.map((n) => Object.getOwnPropertyDescriptor(g, n));
    for (const n of names) {
      Object.defineProperty(g, n, { value: webStorage, configurable: true });
    }
    const kv = new SpyKv();
    const native = new FakeNative();
    // Every line the app prints while it runs (debug traces are on under Jest): none may carry the password.
    const printed: string[] = [];
    const consoleSpies = (
      ["log", "info", "warn", "error", "debug", "trace"] as const
    ).map((m) =>
      jest.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        printed.push(args.map(String).join(" "));
      }),
    );
    try {
      const { service, media, holder } = createAppServices({
        kv,
        native,
        transport: new FakeJellyfin(),
      });
      const outcome = await service.signIn({
        address: "https://media.example",
        username: SYNTHETIC_USER,
        password: SYNTHETIC_PASSWORD,
      });
      expect(outcome.ok).toBe(true);
      const session = holder.current();
      if (session === null) throw new Error("setup");
      const loaded = await new ServerLineupSource(
        media,
        session,
        ALL_LIBRARIES,
      ).load({
        nowMs: 1_794_427_200_000n,
        offsetMinutes: 0,
        clock: () => 0,
      });
      expect(loaded.kind).toBe("ok");
      // The save runs after the sign-in returns: let it land, so it is checked too.
      for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(true);
      // The sealed value opened with the native key: the token and its session fields only, no password (#262).
      const sealed = decodeBlob(
        unb64(kv.values.get(SESSION_STORAGE_KEY) ?? ""),
      );
      if (sealed === null) throw new Error("not a blob");
      const opened = utf8Text(
        unb64(
          await native.open(
            b64(sealed.iv),
            b64(sealed.ciphertext),
            b64(aad(SessionRepository.SESSION_KEY)),
          ),
        ),
      );
      expect(holdsPassword(opened)).toBe(false);
      expect(Object.keys(JSON.parse(opened) as object).sort()).toEqual([
        "address",
        "serverId",
        "token",
        "userId",
        "version",
      ]);

      await service.signOut();
      expect(holder.current()).toBeNull();
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
    } finally {
      consoleSpies.forEach((spy) => spy.mockRestore());
      names.forEach((n, i) => {
        const d = before[i];
        if (d === undefined) delete (g as Record<string, unknown>)[n];
        else Object.defineProperty(g, n, d);
      });
    }
    const keys = new Set(kv.writes.map(([key]) => key));
    expect([...keys].sort()).toEqual(
      [
        DEVICE_ID_STORAGE_KEY,
        SESSION_STORAGE_KEY,
        "stationbreak.server.v1",
      ].sort(),
    );
    for (const [key, value] of kv.writes) {
      expect({ key, token: holdsToken(value) }).toEqual({ key, token: false });
      // Only the token is sealed (never the password): no write holds it in any form either (docs/design/secret-store.md, #262).
      expect({ key, password: holdsPassword(value) }).toEqual({
        key,
        password: false,
      });
    }
    expect(printed.some((line) => holdsPassword(line))).toBe(false);
    for (const spy of [
      webStorage.getItem,
      webStorage.setItem,
      webStorage.removeItem,
      webStorage.clear,
      mockGetItem,
      mockSetItem,
      mockRemoveItem,
      mockMultiSet,
    ]) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it("only the device store's file names a storage API", () => {
    // Every app source file but type-only declarations and the leftover `app/src/secrets/` folder, which is excluded
    // by name and never opened (it is not part of the source tree; the owner removes it).
    const skipped = new Set(["types", "secrets"]);
    const files: string[] = [];
    const walk = (dir: string, skip: ReadonlySet<string>): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!skip.has(entry.name)) walk(full, new Set());
        } else if (
          /\.(ts|tsx)$/.test(entry.name) &&
          !/\.test\./.test(entry.name)
        )
          files.push(full);
      }
    };
    walk(__dirname, skipped);
    expect(files.length).toBeGreaterThan(60);
    const allowed = path.join(__dirname, "storage", "deviceStore.ts");
    expect(files).toContain(allowed);
    const banned =
      /AsyncStorage|localStorage|sessionStorage|SecureStore|Keychain|MMKV|SharedPreferences|react-native-fs|RNFS|from "fs"|require\("fs"\)|writeFile|IndexedDB|document\.cookie/;
    for (const file of files) {
      if (file === allowed) continue;
      const text = fs.readFileSync(file, "utf8");
      // The word may appear in a comment; code lines may not.
      const code = text
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join("\n");
      const name = path.relative(__dirname, file);
      expect({ file: name, hit: banned.exec(code)?.[0] }).toEqual({
        file: name,
        hit: undefined,
      });
    }
  });
});
