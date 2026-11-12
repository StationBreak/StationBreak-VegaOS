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
}>("path");
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { CLIENT_IDENTITY } from "./session/client";
import { SessionHolder } from "./session/sessionHolder";
import { SessionService } from "./session/sessionService";
import { ServerLineupSource } from "./data/serverSource";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_USER,
} from "./data/testing/fakeJellyfin";

// The token is held in memory only until issue #60 decides where it lives. Two checks: a whole sign-in, load and
// sign-out touches no storage API, and the code that handles the session does not even mention one.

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

describe("no storage", () => {
  it("a sign-in, a load and a sign-out call no storage API", async () => {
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
    try {
      const server = new JellyfinMediaServer(
        new FakeJellyfin(),
        { deviceId: () => Promise.resolve("synthetic-device") },
        CLIENT_IDENTITY,
        { timeoutMs: 1000 },
      );
      const service = new SessionService(server, new SessionHolder());
      const outcome = await service.signIn({
        address: "https://media.example",
        username: SYNTHETIC_USER,
        password: SYNTHETIC_PASSWORD,
      });
      expect(outcome.ok).toBe(true);
      const session = service.holder.current();
      if (session === null) throw new Error("setup");
      const loaded = await new ServerLineupSource(server, session).load({
        nowMs: 1_794_427_200_000n,
        offsetMinutes: 0,
        clock: () => 0,
      });
      expect(loaded.kind).toBe("ok");
      service.signOut();
      expect(service.holder.current()).toBeNull();
    } finally {
      names.forEach((n, i) => {
        const d = before[i];
        if (d === undefined) delete (g as Record<string, unknown>)[n];
        else Object.defineProperty(g, n, d);
      });
    }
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

  it("the session, sign-in and data code names no storage API", () => {
    const roots = ["session", "signin", "data"].map((d) =>
      path.join(__dirname, d),
    );
    const files: string[] = [path.join(__dirname, "App.tsx")];
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name))
          files.push(full);
      }
    };
    roots.forEach(walk);
    expect(files.length).toBeGreaterThan(8);
    const banned =
      /AsyncStorage|localStorage|sessionStorage|SecureStore|Keychain|MMKV|SharedPreferences|react-native-fs|RNFS|from "fs"|require\("fs"\)|writeFile|IndexedDB|document\.cookie/;
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      // The word may appear in the comment that says it is not used; code lines may not.
      const code = text
        .split("\n")
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join("\n");
      expect({
        file: path.basename(file),
        hit: banned.exec(code)?.[0],
      }).toEqual({ file: path.basename(file), hit: undefined });
    }
  });
});
