// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Which backend holds the session (docs/design/secret-store.md §4, §4b), and the crypto-file backend through the whole
// app wiring: a sign-in, a restart, a sign-out, a corrupt record, and an http sign-in that is never stored. Synthetic data.

const mockRegistryGet = jest.fn((_name: string): unknown => null);
jest.mock("@amazon-devices/keplerscript-turbomodule-api", () => ({
  TurboModuleRegistry: { get: (name: string) => mockRegistryGet(name) },
}));

import { SessionRepository, serverAddress } from "@stationbreak/core";
import { encodeStoredAddress } from "@stationbreak/core/src/model/serverAddress";
import type { RawRequest, RawResponse } from "@stationbreak/jellyfin";
import { createAppServices } from "../composition";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_TOKEN,
  SYNTHETIC_USER,
} from "../data/testing/fakeJellyfin";
import type { KeyValueStore } from "../storage/deviceStore";
import { SESSION_STORAGE_KEY } from "./blobCodec";
import { CryptoFileSessionStore } from "./cryptoFileStore";
import { FakeCrypto, FakeFiles } from "./cryptoFileTesting";
import { createSessionStore } from "./index";
import { KeystoreSessionStore } from "./keystoreSessionStore";
import { KeystoreCalls } from "./nativeKeystore";
import { KEYSTORE_CONTRACT_VERSION } from "./keystoreContract";
import { FakeNative, b64, unb64, utf8Bytes, utf8Text } from "./testing";

const KEY = SessionRepository.SESSION_KEY;
const VALUE = '{"token":"synthetic-token-0001"}';
const A = `/data/${SESSION_STORAGE_KEY}.a`;
const B = `/data/${SESSION_STORAGE_KEY}.b`;
const TIMEOUT_MS = 1_000;
type Ports = { crypto: FakeCrypto; files: FakeFiles } | null;

/** A session store over `native` and `kv` with the crypto-file ports (null: none) and an orphan hook. */
const storeOf = (
  native: FakeNative | null,
  kv: FakeKv,
  found: Ports,
  onOrphan?: (value: string) => Promise<void>,
) =>
  createSessionStore(native, kv, {
    timeoutMs: TIMEOUT_MS,
    cryptoFile: () => found,
    onOrphan,
  });

class FakeKv implements KeyValueStore {
  readonly values = new Map<string, string>();
  failGet = false;
  async getItem(key: string) {
    if (this.failGet) throw new Error("get");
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
    const store = storeOf(native, kv, p);
    expect((await store.save(KEY, VALUE)).kind).toBe("success");
    expect(hasRecord(files)).toBe(true);
    expect(kv.values.size).toBe(0);
    expect(native.sealCalls).toBe(0);
    expect(await store.load(KEY)).toEqual({ kind: "success", value: VALUE });
  });

  // Decision 3 (#262), as the real module reports it (native `doAvailable`, StationBreakKeystore.cpp): a keystore that is not
  // there at all (NotSupportedError on the stick) is status `unavailable` with level `none`; one that is PRESENT but not
  // accepted is status `unavailable` with its level (`software` or `unknown`). Only `none` may use the crypto-file backend: a
  // refused keystore keeps nothing, and nothing is written.
  it.each([
    ["none", true],
    ["software", false],
    ["unknown", false],
    ["quantum", false],
    ["", false],
    ["tee", false],
  ])(
    "status unavailable at level %j: the crypto-file backend is used only for none (%s)",
    async (level, cryptoFile) => {
      const native = new FakeNative();
      native.availability = {
        contract: KEYSTORE_CONTRACT_VERSION,
        status: "unavailable",
        level,
      };
      const kv = new FakeKv();
      const { ports: p, files, crypto } = ports();
      const store = storeOf(native, kv, p);
      expect((await store.save(KEY, VALUE)).kind).toBe(
        cryptoFile ? "success" : "failure",
      );
      expect(hasRecord(files)).toBe(cryptoFile);
      if (!cryptoFile) {
        expect(kv.values.size).toBe(0);
        expect(crypto.randomCalls).toBe(0);
        expect(crypto.generateCalls).toBe(0);
        expect(native.sealCalls).toBe(0);
        expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
      }
    },
  );

  it("a software-level refusal with an earlier crypto-file record hands it back unmoved and wipes it on the next save", async () => {
    const native = new FakeNative();
    native.availability = {
      contract: KEYSTORE_CONTRACT_VERSION,
      status: "unavailable",
      level: "software",
    };
    const { ports: p, files, crypto } = ports();
    await new CryptoFileSessionStore(crypto, files).save(KEY, VALUE);
    const store = storeOf(native, new FakeKv(), p);
    expect(await store.load(KEY)).toEqual({ kind: "success", value: VALUE });
    expect(hasRecord(files)).toBe(true);
    expect((await store.save(KEY, VALUE)).kind).toBe("failure");
    expect(hasRecord(files)).toBe(false);
  });

  // Phil accepted the crypto-file threat model for a keystore that cannot be used (absent, or unavailable on the stick);
  // a keystore that is present but refused keeps the session in memory, as before.
  it("no native module at all, and a module that rejects its probe with `unavailable`, go to the crypto-file backend", async () => {
    const rejecting = new FakeNative();
    rejecting.override.available = () =>
      Promise.reject(new Error("unavailable"));
    for (const native of [null, rejecting]) {
      const { ports: p, files } = ports();
      const store = storeOf(native, new FakeKv(), p);
      expect((await store.save(KEY, VALUE)).kind).toBe("success");
      expect(hasRecord(files)).toBe(true);
    }
  });

  it.each<[string, (n: FakeNative) => void]>([
    [
      "a software-only keystore (refused)",
      (n) => {
        n.availability = {
          contract: KEYSTORE_CONTRACT_VERSION,
          status: "ok",
          level: "software",
        };
      },
    ],
    [
      "a level it does not know",
      (n) => {
        n.availability = {
          contract: KEYSTORE_CONTRACT_VERSION,
          status: "ok",
          level: "quantum",
        };
      },
    ],
    [
      "another contract version",
      (n) => {
        n.availability = {
          contract: KEYSTORE_CONTRACT_VERSION + 1,
          status: "ok",
          level: "tee",
        };
      },
    ],
  ])(
    "%s keeps the session in memory: the crypto-file backend is NOT used",
    async (_name, set) => {
      const native = new FakeNative();
      set(native);
      const kv = new FakeKv();
      const { ports: p, files, crypto } = ports();
      const store = storeOf(native, kv, p);
      expect((await store.save(KEY, VALUE)).kind).toBe("failure");
      expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
      // The record an earlier launch may have left is looked at (never wiped unread), but nothing is written or sealed.
      expect(files.log.filter((l) => l.startsWith("write "))).toEqual([]);
      expect(crypto.randomCalls).toBe(0);
      expect(crypto.generateCalls).toBe(0);
      expect(kv.values.size).toBe(0);
    },
  );

  it("a usable native keystore is tried first and holds the session, and the crypto-file backend keeps nothing", async () => {
    const native = new FakeNative();
    const kv = new FakeKv();
    const { ports: p, files, crypto } = ports();
    const store = storeOf(native, kv, p);
    expect((await store.save(KEY, VALUE)).kind).toBe("success");
    expect(native.sealCalls).toBe(1);
    expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(true);
    expect(hasRecord(files)).toBe(false);
    expect(crypto.randomCalls).toBe(0);
  });

  // A leftover is deleted only once it has been READ in this process, and a
  // session in it that was not handed back (found beside a different one, or found only at delete time) is revoked first.
  describe("a crypto-file leftover is deleted only after it has been read, and revoked first when it was not handed back", () => {
    const stored = (token: string): string =>
      JSON.stringify({
        version: 1,
        userId: "a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0",
        token,
        serverId: "0123456789abcdef0123456789abcdef",
        address: encodeStoredAddress(
          serverAddress("Https", "media.example", 443),
        ),
      });
    const X = stored("synthetic-token-x");
    const Y = stored("synthetic-token-y");
    const leftover = async (text = X) => {
      const crypto = new FakeCrypto();
      const files = new FakeFiles();
      await new CryptoFileSessionStore(crypto, files).save(KEY, text);
      expect(hasRecord(files)).toBe(true);
      const orphans: string[] = [];
      const seenAtRevoke: boolean[] = [];
      const hook = async (value: string) => {
        orphans.push(value);
        seenAtRevoke.push(hasRecord(files));
      };
      return {
        crypto,
        files,
        ports: { crypto, files },
        hook,
        orphans,
        seenAtRevoke,
      };
    };
    const slot = (files: FakeFiles): string => (files.files.has(A) ? A : B);
    const make = (
      l: Awaited<ReturnType<typeof leftover>>,
      native: FakeNative = new FakeNative(),
      kv: FakeKv = new FakeKv(),
    ) => storeOf(native, kv, l.ports, l.hook);

    it("a load that finds nothing in the keystore hands the leftover back, moves it and deletes it: nothing to revoke here", async () => {
      const l = await leftover();
      expect(await make(l).load(KEY)).toEqual({ kind: "success", value: X });
      expect(hasRecord(l.files)).toBe(false);
      expect(l.orphans).toEqual([]);
    });

    it("a leftover beside a DIFFERENT keystore session is revoked, and only then deleted (path 1)", async () => {
      const l = await leftover();
      const native = new FakeNative();
      const kv = new FakeKv();
      // A session is kept by the keystore, and a record of another session turns up in the crypto-file backend beside it.
      const first = make(l, native, kv);
      expect((await first.save(KEY, Y)).kind).toBe("success");
      // That save met the readable leftover and revoked it as the previous session; start the count again.
      l.orphans.length = 0;
      l.seenAtRevoke.length = 0;
      await new CryptoFileSessionStore(l.crypto, l.files).save(KEY, X);
      expect(hasRecord(l.files)).toBe(true);
      const next = make(l, native, kv);
      expect(await next.load(KEY)).toEqual({ kind: "success", value: Y });
      expect(l.orphans).toEqual([X]);
      // The record was still there when the revoke ran, and is gone afterwards.
      expect(l.seenAtRevoke).toEqual([true]);
      expect(hasRecord(l.files)).toBe(false);
    });

    it("the SAME session beside the keystore's (a move that left its copy) is deleted without a revoke", async () => {
      const l = await leftover(X);
      const native = new FakeNative();
      const kv = new FakeKv();
      const store = make(l, native, kv);
      // Put the same session in the keystore directly, leaving the leftover.
      await new KeystoreSessionStore(
        new KeystoreCalls(native, TIMEOUT_MS),
        kv,
      ).save(KEY, X);
      expect(await store.load(KEY)).toEqual({ kind: "success", value: X });
      expect(l.orphans).toEqual([]);
      expect(hasRecord(l.files)).toBe(false);
    });

    // The revoke is started before the deletion and NOT awaited (a launch restore waits on the
    // repository's one chain), so a hook that never answers delays nothing.
    it("a hook that never answers does not delay the load or hold the deletion, and was started", async () => {
      const l = await leftover();
      const native = new FakeNative();
      const kv = new FakeKv();
      await new KeystoreSessionStore(
        new KeystoreCalls(native, TIMEOUT_MS),
        kv,
      ).save(KEY, Y);
      const started: string[] = [];
      const store = storeOf(native, kv, l.ports, (value) => {
        started.push(value);
        return new Promise<void>(() => undefined);
      });
      expect(await store.load(KEY)).toEqual({ kind: "success", value: Y });
      expect(started).toEqual([X]);
      expect(hasRecord(l.files)).toBe(false);
    });

    it("a hook that never answers does not delay a save or a clear that retires an unread leftover either", async () => {
      for (const act of ["save", "clear"] as const) {
        const l = await leftover();
        const started: string[] = [];
        const store = storeOf(
          new FakeNative(),
          new FakeKv(),
          l.ports,
          (value) => {
            started.push(value);
            return new Promise<void>(() => undefined);
          },
        );
        const result =
          act === "save" ? await store.save(KEY, Y) : await store.clear(KEY);
        expect(result.kind).toBe("success");
        expect(started).toEqual([X]);
        expect(hasRecord(l.files)).toBe(false);
      }
    });

    // A leftover that is the SAME session as the live one is never revoked (it would sign the
    // live session out), whichever path finds it.
    it("a save of the same session beside an unread leftover deletes it without revoking (a transient read failure earlier)", async () => {
      const l = await leftover(X);
      const native = new FakeNative();
      const kv = new FakeKv();
      const store = make(l, native, kv);
      expect((await store.save(KEY, X)).kind).toBe("success");
      expect(l.orphans).toEqual([]);
      expect(hasRecord(l.files)).toBe(false);
      // The same save of ANOTHER session does revoke what it finds.
      const other = await leftover(X);
      expect((await make(other).save(KEY, Y)).kind).toBe("success");
      expect(other.orphans).toEqual([X]);
    });

    it("a clear of the live session beside an unread leftover of the same session deletes it without revoking", async () => {
      const l = await leftover(X);
      const native = new FakeNative();
      const kv = new FakeKv();
      await new KeystoreSessionStore(
        new KeystoreCalls(native, TIMEOUT_MS),
        kv,
      ).save(KEY, X);
      const store = make(l, native, kv);
      // A transient read failure at the load leaves the leftover unread.
      l.files.failRead.add(slot(l.files));
      expect(await store.load(KEY)).toEqual({ kind: "success", value: X });
      l.files.failRead.clear();
      expect((await store.clear(KEY)).kind).toBe("success");
      expect(l.orphans).toEqual([]);
      expect(hasRecord(l.files)).toBe(false);
    });

    it("a hook that throws or rejects does not hold the deletion either", async () => {
      for (const hook of [
        () => Promise.reject(new Error("no")),
        () => {
          throw new Error("no");
        },
      ]) {
        const l = await leftover();
        const native = new FakeNative();
        const kv = new FakeKv();
        await new KeystoreSessionStore(
          new KeystoreCalls(native, TIMEOUT_MS),
          kv,
        ).save(KEY, Y);
        const store = storeOf(native, kv, l.ports, hook as () => Promise<void>);
        expect(await store.load(KEY)).toEqual({ kind: "success", value: Y });
        expect(hasRecord(l.files)).toBe(false);
      }
    });

    it("a save before any read reads the leftover, revokes it as an orphan and deletes it", async () => {
      const l = await leftover();
      expect((await make(l).save(KEY, Y)).kind).toBe("success");
      expect(l.orphans).toEqual([X]);
      expect(hasRecord(l.files)).toBe(false);
    });

    it("case 1: a keystore load that fails still hands the leftover back, and the save that follows deletes it WITHOUT a second revoke", async () => {
      const l = await leftover();
      const kv = new FakeKv();
      const store = make(l, new FakeNative(), kv);
      kv.failGet = true;
      expect(await store.load(KEY)).toEqual({ kind: "success", value: X });
      expect(hasRecord(l.files)).toBe(true);
      kv.failGet = false;
      expect((await store.save(KEY, Y)).kind).toBe("success");
      expect(hasRecord(l.files)).toBe(false);
      expect(l.orphans).toEqual([]);
    });

    // Decision (#262): a leftover that cannot be read cannot be revoked; it is wiped (once), not kept for ever.
    it("case 1 with a leftover that cannot be read either: the load fails, and a later save wipes the unreadable leftover, unrevoked", async () => {
      const l = await leftover();
      const kv = new FakeKv();
      const store = make(l, new FakeNative(), kv);
      kv.failGet = true;
      l.files.failRead.add(slot(l.files));
      expect((await store.load(KEY)).kind).toBe("failure");
      kv.failGet = false;
      expect((await store.save(KEY, Y)).kind).toBe("success");
      expect(hasRecord(l.files)).toBe(false);
      expect(l.orphans).toEqual([]);
    });

    it("case 2: an unreadable leftover is wiped by the first save or clear that meets it, which says incomplete ONCE; the next clear is complete", async () => {
      const l = await leftover();
      const store = make(l);
      const path = slot(l.files);
      l.files.failRead.add(path);
      expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
      // The save keeps its own result (success); the leftover is wiped, never revoked (it could not be read).
      expect((await store.save(KEY, Y)).kind).toBe("success");
      expect(l.files.files.has(path)).toBe(false);
      expect(l.orphans).toEqual([]);
      l.files.failRead.clear();
      expect((await store.clear(KEY)).kind).toBe("success");
      expect(await make(l).load(KEY)).toEqual({ kind: "success", value: null });
    });

    it("a read that fails once is read again before a leftover is given up on: a hiccup does not discard a token that can be revoked", async () => {
      const l = await leftover();
      l.files.failReadOnce.add(slot(l.files));
      expect((await make(l).clear(KEY)).kind).toBe("success");
      expect(l.orphans).toEqual([X]);
      expect(hasRecord(l.files)).toBe(false);
    });

    it("a leftover that fails to read twice is wiped unrevoked, and a save that does it leaves a fixed-word trace", async () => {
      const l = await leftover();
      l.files.failRead.add(slot(l.files));
      const log = jest
        .spyOn(console, "log")
        .mockImplementation(() => undefined);
      try {
        expect((await make(l).save(KEY, Y)).kind).toBe("success");
        expect(log).toHaveBeenCalledWith("[sb-debug] leftover:wiped-unrevoked");
        expect(hasRecord(l.files)).toBe(false);
        expect(l.orphans).toEqual([]);
      } finally {
        log.mockRestore();
      }
    });

    it("a clear that meets an unreadable leftover wipes it and reports incomplete once; the second sign-out is clean, not incomplete for ever", async () => {
      const l = await leftover();
      const store = make(l);
      l.files.failRead.add(slot(l.files));
      expect((await store.clear(KEY)).kind).toBe("failure");
      expect(hasRecord(l.files)).toBe(false);
      expect(l.orphans).toEqual([]);
      expect((await store.clear(KEY)).kind).toBe("success");
      expect((await store.clear(KEY)).kind).toBe("success");
    });

    it("a clear before any read tries one read: a session is revoked and deleted, nothing is just deleted, unreadable is wiped and incomplete once", async () => {
      const a = await leftover();
      expect((await make(a).clear(KEY)).kind).toBe("success");
      expect(a.orphans).toEqual([X]);
      expect(hasRecord(a.files)).toBe(false);

      const b = await leftover();
      const clean = new FakeFiles();
      const cleanStore = storeOf(
        new FakeNative(),
        new FakeKv(),
        { crypto: b.crypto, files: clean },
        b.hook,
      );
      expect((await cleanStore.clear(KEY)).kind).toBe("success");
      expect(b.orphans).toEqual([]);

      const c = await leftover();
      c.files.failRead.add(slot(c.files));
      // Unreadable: wiped unrevoked, and the clear says incomplete this once.
      expect((await make(c).clear(KEY)).kind).toBe("failure");
      expect(hasRecord(c.files)).toBe(false);
      expect(c.orphans).toEqual([]);
    });

    it("a fully damaged leftover is deleted by the read, and a clear after it succeeds", async () => {
      const l = await leftover();
      l.files.files.set(slot(l.files), "damaged");
      const store = make(l);
      expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
      expect(hasRecord(l.files)).toBe(false);
      expect((await store.clear(KEY)).kind).toBe("success");
    });

    it("a deletion that fails fails the clear (a record that really is in the file system used)", async () => {
      const l = await leftover();
      const store = make(l);
      await store.load(KEY);
      // The load moved and deleted it; put a real record back, then make its removal fail.
      await new CryptoFileSessionStore(l.crypto, l.files).save(KEY, X);
      const path = slot(l.files);
      l.files.failRemove.add(path);
      expect((await store.clear(KEY)).kind).toBe("failure");
      expect(l.files.files.has(path)).toBe(true);
    });

    describe("the store that keeps nothing (a refused keystore) treats a leftover the same way", () => {
      const soft = () => {
        const n = new FakeNative();
        n.availability = {
          contract: KEYSTORE_CONTRACT_VERSION,
          status: "ok",
          level: "software",
        };
        return n;
      };

      it.each<[string, () => FakeNative]>([
        ["a software level", soft],
        [
          "an unknown level",
          () => {
            const n = new FakeNative();
            n.availability = {
              contract: KEYSTORE_CONTRACT_VERSION,
              status: "ok",
              level: "quantum",
            };
            return n;
          },
        ],
        [
          "another contract version",
          () => {
            const n = new FakeNative();
            n.availability = {
              contract: KEYSTORE_CONTRACT_VERSION + 1,
              status: "ok",
              level: "tee",
            };
            return n;
          },
        ],
      ])(
        "%s: hands the session back WITHOUT deleting it; the save or clear that follows deletes it, with no second revoke",
        async (_name, native) => {
          const l = await leftover();
          const kv = new FakeKv();
          const store = make(l, native(), kv);
          expect(await store.load(KEY)).toEqual({ kind: "success", value: X });
          // A TV app killed now leaves it for the next launch to hand back again.
          expect(hasRecord(l.files)).toBe(true);
          expect(await store.load(KEY)).toEqual({ kind: "success", value: X });
          expect((await store.save(KEY, Y)).kind).toBe("failure");
          expect(hasRecord(l.files)).toBe(false);
          expect(l.orphans).toEqual([]);
          expect(kv.values.size).toBe(0);
          expect(await store.load(KEY)).toEqual({
            kind: "success",
            value: null,
          });
        },
      );

      it("an unreadable record is wiped unrevoked by the save or clear that meets it, which says incomplete once", async () => {
        const l = await leftover();
        const store = make(l, soft());
        l.files.failRead.add(slot(l.files));
        expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
        // The store that keeps nothing never reports a save as stored; the unreadable leftover is wiped all the same.
        expect((await store.save(KEY, Y)).kind).toBe("failure");
        expect(hasRecord(l.files)).toBe(false);
        expect(l.orphans).toEqual([]);
        expect((await store.clear(KEY)).kind).toBe("success");
      });

      it("a save before any read revokes what it finds as an orphan and deletes it", async () => {
        const l = await leftover();
        expect((await make(l, soft()).save(KEY, Y)).kind).toBe("failure");
        expect(l.orphans).toEqual([X]);
        expect(hasRecord(l.files)).toBe(false);
      });
    });
  });

  describe("through the app's wiring: a session found beside another is revoked on the server before it is deleted", () => {
    const ORPHAN_TOKEN = "synthetic-token-orphan";
    /** Signs in with a token of its own, and accepts it on every later call (the fake knows only one token). */
    class TokenFake extends FakeJellyfin {
      readonly logoutTokens: string[] = [];
      constructor(private readonly token: string) {
        super();
      }
      override send(request: RawRequest): Promise<RawResponse> {
        const path = new URL(request.url).pathname;
        const auth = request.headers.Authorization ?? "";
        if (path === "/Sessions/Logout") this.logoutTokens.push(auth);
        const swapped = auth.includes(this.token)
          ? {
              ...request,
              headers: {
                ...request.headers,
                Authorization: auth.replace(this.token, SYNTHETIC_TOKEN),
              },
            }
          : request;
        return super.send(swapped).then((response) => {
          if (
            path === "/Users/AuthenticateByName" &&
            response.kind === "response"
          ) {
            return {
              ...response,
              body: response.body.replace(SYNTHETIC_TOKEN, this.token),
            };
          }
          return response;
        });
      }
    }
    const input = {
      address: "https://media.example",
      username: SYNTHETIC_USER,
      password: SYNTHETIC_PASSWORD,
    };
    const settle = async () => {
      for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
    };
    const unavailable = () => {
      const n = new FakeNative();
      n.availability = {
        contract: KEYSTORE_CONTRACT_VERSION,
        status: "unavailable",
        level: "none",
      };
      return n;
    };

    it("leftover readable but beside a keystore session -> next launch: the old session is logged out on the server, then deleted", async () => {
      const files = new FakeFiles();
      const crypto = new FakeCrypto();
      const first = createAppServices({
        kv: new FakeKv(),
        native: unavailable(),
        cryptoFile: { crypto, files },
        transport: new TokenFake(ORPHAN_TOKEN),
      });
      await first.service.signIn(input);
      await settle();
      expect(hasRecord(files)).toBe(true);
      const kept = new Map(files.files);

      const kv = new FakeKv();
      const native = new FakeNative();
      const second = createAppServices({
        kv,
        native,
        cryptoFile: { crypto, files },
        transport: new FakeJellyfin(),
      });
      expect(await second.service.signIn(input)).toEqual({ ok: true });
      await settle();
      // The sign-in met the readable leftover: it was revoked as the previous session and deleted (the same path the
      // third launch would have taken), so put a copy of it back as a record found beside the keystore's session.
      for (const [file, text] of kept) files.files.set(file, text);
      expect(hasRecord(files)).toBe(true);

      const transport = new TokenFake(ORPHAN_TOKEN);
      const third = createAppServices({
        kv,
        native,
        cryptoFile: { crypto, files },
        transport,
      });
      expect((await third.service.restore()).kind === "held").toBe(true);
      await settle();
      expect(transport.logoutTokens.some((a) => a.includes(ORPHAN_TOKEN))).toBe(
        true,
      );
      expect(hasRecord(files)).toBe(false);
    });
  });

  describe("the crypto-file ports are looked for lazily", () => {
    const unavailable = () => {
      const n = new FakeNative();
      n.availability = {
        contract: KEYSTORE_CONTRACT_VERSION,
        status: "unavailable",
        level: "none",
      };
      return n;
    };
    const fresh = () => ports();

    it("not at all while the probe fails, and at most once when decisions need them", async () => {
      const failing = new FakeNative();
      failing.override.available = () => Promise.reject(new Error("failed"));
      const found = jest.fn(() => fresh().ports);
      const a = createSessionStore(failing, new FakeKv(), {
        timeoutMs: TIMEOUT_MS,
        cryptoFile: found,
      });
      expect((await a.load(KEY)).kind).toBe("failure");
      expect((await a.load(KEY)).kind).toBe("failure");
      expect(found).not.toHaveBeenCalled();

      const b = createSessionStore(unavailable(), new FakeKv(), {
        timeoutMs: TIMEOUT_MS,
        cryptoFile: found,
      });
      await b.save(KEY, VALUE);
      await b.load(KEY);
      await b.clear(KEY);
      expect(found).toHaveBeenCalledTimes(1);

      // A usable keystore needs them too (to look for a leftover): once.
      const c = createSessionStore(new FakeNative(), new FakeKv(), {
        timeoutMs: TIMEOUT_MS,
        cryptoFile: found,
      });
      await c.load(KEY);
      await c.save(KEY, VALUE);
      expect(found).toHaveBeenCalledTimes(2);
    });

    it.each<[string, () => never | null]>([
      [
        "throws",
        () => {
          throw new Error("no native part");
        },
      ],
      ["finds nothing", () => null],
    ])(
      "a lookup that %s loses the backend, not the store: the session is kept in memory only",
      async (_name, find) => {
        const store = createSessionStore(unavailable(), new FakeKv(), {
          timeoutMs: TIMEOUT_MS,
          cryptoFile: find,
        });
        expect((await store.save(KEY, VALUE)).kind).toBe("failure");
        expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
      },
    );

    it("the app's wiring does not look for them at startup, only when the first decision needs them", async () => {
      const find = jest.fn(() => null);
      jest.resetModules();
      jest.doMock("./keplerCryptoPorts", () => ({ findCryptoPorts: find }));
      try {
        const { createAppServices: create } = require("../composition") as {
          createAppServices: typeof createAppServices;
        };
        const app = create({
          kv: new FakeKv(),
          native: unavailable(),
          transport: new FakeJellyfin(),
        });
        expect(find).not.toHaveBeenCalled();
        await app.service.restore();
        expect(find).toHaveBeenCalledTimes(1);
        await app.service.restore();
        expect(find).toHaveBeenCalledTimes(1);
      } finally {
        jest.dontMock("./keplerCryptoPorts");
        jest.resetModules();
      }
    });
  });

  it("with no ports either, the session is kept nowhere, as before", async () => {
    const native = new FakeNative();
    native.availability = {
      contract: KEYSTORE_CONTRACT_VERSION,
      status: "unavailable",
      level: "none",
    };
    const kv = new FakeKv();
    const store = storeOf(native, kv, null);
    expect((await store.save(KEY, VALUE)).kind).toBe("failure");
    expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
    expect(kv.values.size).toBe(0);
  });

  it("a probe that fails decides nothing: that call fails, and the crypto-file backend is not used for it", async () => {
    const native = new FakeNative();
    native.override.available = () => Promise.reject(new Error("failed"));
    const { ports: p, files } = ports();
    const store = storeOf(native, new FakeKv(), p);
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
    expect((await second.service.restore()).kind === "held").toBe(true);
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
    expect((await second.service.restore()).kind === "held").toBe(true);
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
    expect((await second.service.restore()).kind === "held").toBe(false);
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

  // A session kept by a launch whose keystore was unavailable must not be stranded when a later
  // launch's keystore works.
  describe("an earlier launch used the crypto-file backend and a later one has a usable keystore", () => {
    const usable = (
      native: FakeNative,
      kv: FakeKv,
      files: FakeFiles,
      crypto: FakeCrypto,
      transport = new FakeJellyfin(),
    ) =>
      createAppServices({
        kv,
        native,
        cryptoFile: { crypto, files },
        transport,
      });

    it("restores that session, moves it into the keystore and wipes the crypto-file record", async () => {
      const files = new FakeFiles();
      const crypto = new FakeCrypto();
      const first = launch(files, crypto);
      await first.service.signIn(input);
      await settle();
      expect(hasRecord(files)).toBe(true);

      const kv = new FakeKv();
      const native = new FakeNative();
      const second = usable(native, kv, files, crypto);
      expect((await second.service.restore()).kind === "held").toBe(true);
      expect(second.holder.current()).not.toBeNull();
      expect(hasRecord(files)).toBe(false);
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(true);
      expect(native.sealCalls).toBe(1);
    });

    it("a sign-out on that launch revokes the token on the server and leaves nothing anywhere", async () => {
      const files = new FakeFiles();
      const crypto = new FakeCrypto();
      const first = launch(files, crypto);
      await first.service.signIn(input);
      await settle();
      const kv = new FakeKv();
      const transport = new FakeJellyfin();
      const second = usable(new FakeNative(), kv, files, crypto, transport);
      expect((await second.service.restore()).kind === "held").toBe(true);
      await second.service.signOut();
      expect(transport.paths).toContain("/Sessions/Logout");
      expect(hasRecord(files)).toBe(false);
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
    });

    it("a sign-out before any restore still revokes that session once and wipes the crypto-file record", async () => {
      const files = new FakeFiles();
      const crypto = new FakeCrypto();
      const first = launch(files, crypto);
      await first.service.signIn(input);
      await settle();
      const transport = new FakeJellyfin();
      const second = usable(
        new FakeNative(),
        new FakeKv(),
        files,
        crypto,
        transport,
      );
      await second.service.signOut();
      await settle();
      expect(hasRecord(files)).toBe(false);
      expect(
        transport.paths.filter((p) => p === "/Sessions/Logout"),
      ).toHaveLength(1);
    });

    it("a new sign-in on that launch revokes the earlier session and leaves only the keystore's", async () => {
      const files = new FakeFiles();
      const crypto = new FakeCrypto();
      const first = launch(files, crypto);
      await first.service.signIn(input);
      await settle();
      const kv = new FakeKv();
      const transport = new FakeJellyfin();
      const second = usable(new FakeNative(), kv, files, crypto, transport);
      expect(await second.service.signIn(input)).toEqual({ ok: true });
      await settle();
      expect(hasRecord(files)).toBe(false);
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(true);
    });

    it("a leftover that cannot be read decides nothing: the keystore's answer stands and the record stays", async () => {
      const files = new FakeFiles();
      const crypto = new FakeCrypto();
      const first = launch(files, crypto);
      await first.service.signIn(input);
      await settle();
      const record = A in Object.fromEntries(files.files) ? A : B;
      files.failRead.add(record);
      const second = usable(new FakeNative(), new FakeKv(), files, crypto);
      expect((await second.service.restore()).kind === "held").toBe(false);
      expect(files.files.has(record)).toBe(true);
    });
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
