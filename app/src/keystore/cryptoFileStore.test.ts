// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The crypto-file session store (docs/design/secret-store.md §4b) against a crypto port that really seals (AES-256-GCM
// from Node's crypto) and a file port that is a map with fault switches. Synthetic values only.

import { SessionRepository } from "@stationbreak/core";
import type { KeyValueStore } from "../storage/deviceStore";
import { aad, base64FromBytes, SESSION_STORAGE_KEY } from "./blobCodec";
import {
  AuthenticationFailed,
  CryptoFileSessionStore,
} from "./cryptoFileStore";
import { FakeCrypto, FakeFiles } from "./cryptoFileTesting";
import { b64, unb64, utf8Bytes, utf8Text } from "./testing";

const KEY = SessionRepository.SESSION_KEY;
const TOKEN = "synthetic-token-0001";
const VALUE = `{"token":"${TOKEN}"}`;
const A = `/data/${SESSION_STORAGE_KEY}.a`;
const B = `/data/${SESSION_STORAGE_KEY}.b`;

class FakeKv implements KeyValueStore {
  readonly values = new Map<string, string>();
  failRemove = false;
  async getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  async removeItem(key: string) {
    if (this.failRemove) throw new Error("remove");
    this.values.delete(key);
  }
}

function rig() {
  const crypto = new FakeCrypto();
  const files = new FakeFiles();
  const kv = new FakeKv();
  const store = new CryptoFileSessionStore(crypto, files, kv);
  return { crypto, files, kv, store };
}

const holdsToken = (text: string): boolean =>
  text.includes(TOKEN) ||
  text.includes(b64(utf8Bytes(TOKEN))) ||
  utf8Text(unb64(text)).includes(TOKEN);

const slotsHolding = (files: FakeFiles): string[] =>
  [A, B].filter((p) => files.files.has(p));

describe("CryptoFileSessionStore", () => {
  it("saves and loads a value, and keeps nothing readable: the record holds the sealed blob and its key, not the token", async () => {
    const { store, files } = rig();
    expect(await store.save(KEY, VALUE)).toEqual({
      kind: "success",
      value: undefined,
    });
    expect(await store.load(KEY)).toEqual({ kind: "success", value: VALUE });
    const record = [...files.files.values()][0];
    expect(holdsToken(record)).toBe(false);
    const parsed = JSON.parse(record) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(["b", "k", "n", "v"]);
    expect(unb64(parsed.k as string)).toHaveLength(32);
  });

  it("loads nothing when nothing is stored, and makes no key for it", async () => {
    const { store, crypto } = rig();
    expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
    expect(crypto.generateCalls).toBe(0);
    expect(crypto.randomCalls).toBe(0);
  });

  it("makes a fresh nonce and a fresh key for every save, alternating the two slots and leaving one", async () => {
    const { store, crypto, files } = rig();
    for (let i = 0; i < 4; i++) await store.save(KEY, `${VALUE}-${i}`);
    expect(new Set(crypto.nonces).size).toBe(4);
    expect(new Set(crypto.keys).size).toBe(4);
    expect(slotsHolding(files)).toHaveLength(1);
    expect(await store.load(KEY)).toEqual({
      kind: "success",
      value: `${VALUE}-3`,
    });
    // a, b, a, b: the slot that does not hold the current record is the one written.
    const writes = files.log.filter((l) => l.startsWith("write "));
    expect(writes).toEqual([
      `write ${A}`,
      `write ${B}`,
      `write ${A}`,
      `write ${B}`,
    ]);
  });

  // The stick's writeStringToFile rejects AlreadyExists over an existing file (measured, #262): the target slot is removed
  // first, and that can never cost the only good record, because the slot written is the one that does NOT hold it.
  it("rewrites over a slot that still holds an older file, where a write cannot replace", async () => {
    const { store, files } = rig();
    expect(files.rejectOverwrite).toBe(true);
    await store.save(KEY, `${VALUE}-0`);
    const old = files.files.get(A) ?? "";
    await store.save(KEY, `${VALUE}-1`);
    // The older record was left behind in slot a (its removal failed once), and the next save must write there again.
    files.files.set(A, old);
    expect((await store.save(KEY, `${VALUE}-2`)).kind).toBe("success");
    expect(await store.load(KEY)).toEqual({
      kind: "success",
      value: `${VALUE}-2`,
    });
    const log = files.log;
    const removeAt = log.lastIndexOf(`remove ${A}`);
    const writeAt = log.lastIndexOf(`write ${A}`);
    expect(removeAt).toBeGreaterThan(-1);
    expect(removeAt).toBeLessThan(writeAt);
  });

  /** Two slots: the newest record (value 1) and an older one (value 0) that a failed removal left behind. */
  async function twoSlots() {
    const r = rig();
    await r.store.save(KEY, `${VALUE}-0`);
    const olderSlot = slotsHolding(r.files)[0];
    const olderText = r.files.files.get(olderSlot) ?? "";
    await r.store.save(KEY, `${VALUE}-1`);
    const newerSlot = slotsHolding(r.files)[0];
    r.files.files.set(olderSlot, olderText);
    return { ...r, olderSlot, newerSlot };
  }

  // A sign-out reads the newest record and revokes it, then clears. Whatever survives a clear that fails must be that
  // record, never an older token nobody revoked: the older slot goes first, and the first one that will not go ends the wipe.
  describe("a clear that fails leaves only the newest record, the one that was revoked", () => {
    it.each([
      ["the older slot will not go", "older"],
      ["the newer slot will not go", "newer"],
      ["neither slot will go", "both"],
    ] as const)("%s", async (_name, stuck) => {
      for (const lie of [false, true]) {
        const { store, files, olderSlot, newerSlot } = await twoSlots();
        // A remove that fails, and one that reports success and leaves the file (a platform that lies).
        const stick = lie ? files.silentRemove : files.failRemove;
        if (stuck !== "newer") stick.add(olderSlot);
        if (stuck !== "older") stick.add(newerSlot);
        expect((await store.clear(KEY)).kind).toBe("failure");
        files.failRemove.clear();
        files.silentRemove.clear();
        expect(files.files.has(newerSlot)).toBe(true);
        expect(await store.load(KEY)).toEqual({
          kind: "success",
          value: `${VALUE}-1`,
        });
      }
    });

    it("an older slot whose remove lies is not followed by removing the newer one", async () => {
      const { store, files, olderSlot, newerSlot } = await twoSlots();
      files.silentRemove.add(olderSlot);
      files.log.length = 0;
      expect((await store.clear(KEY)).kind).toBe("failure");
      expect(files.log.filter((l) => l.startsWith("remove "))).toEqual([
        `remove ${olderSlot}`,
      ]);
      expect(files.files.has(newerSlot)).toBe(true);
    });

    it("a slot the platform cannot read stops the clear before anything is removed (it may hold the newest record)", async () => {
      for (const fault of ["failRead", "failExists"] as const) {
        const { store, files, olderSlot, newerSlot } = await twoSlots();
        files[fault].add(newerSlot);
        files.log.length = 0;
        expect((await store.clear(KEY)).kind).toBe("failure");
        expect(files.log.filter((l) => l.startsWith("remove "))).toEqual([]);
        expect(files.files.has(olderSlot)).toBe(true);
        expect(files.files.has(newerSlot)).toBe(true);
      }
    });

    it("a persistently unreadable slot fails a save too, before anything is removed or written", async () => {
      const { store, files, newerSlot } = await twoSlots();
      files.failRead.add(newerSlot);
      files.log.length = 0;
      expect((await store.save(KEY, `${VALUE}-2`)).kind).toBe("failure");
      expect(files.log.filter((l) => /^(write|remove) /.test(l))).toEqual([]);
    });

    it("both slots stuck: the newest record still loads", async () => {
      const { store, files, olderSlot, newerSlot } = await twoSlots();
      files.failRemove.add(olderSlot);
      files.failRemove.add(newerSlot);
      expect((await store.clear(KEY)).kind).toBe("failure");
      files.failRemove.clear();
      expect(files.files.has(newerSlot)).toBe(true);
      expect(await store.load(KEY)).toEqual({
        kind: "success",
        value: `${VALUE}-1`,
      });
    });

    it("the older slot is removed first, and a slot that will not go stops the wipe before the newer one is touched", async () => {
      const { store, files, olderSlot, newerSlot } = await twoSlots();
      files.failRemove.add(olderSlot);
      files.log.length = 0;
      await store.clear(KEY);
      const removes = files.log.filter((l) => l.startsWith("remove "));
      expect(removes).toEqual([`remove ${olderSlot}`]);
      expect(files.files.has(newerSlot)).toBe(true);
    });

    it("a clear that can remove both removes the older first and then succeeds", async () => {
      const { store, files, olderSlot, newerSlot } = await twoSlots();
      files.log.length = 0;
      expect((await store.clear(KEY)).kind).toBe("success");
      const removes = files.log.filter((l) => l.startsWith("remove "));
      expect(removes).toEqual([`remove ${olderSlot}`, `remove ${newerSlot}`]);
      expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
    });
  });

  describe("discard (an unreadable leftover that nothing can revoke)", () => {
    it("removes both slots although one cannot be read, which clear refuses to do", async () => {
      const { store, files, olderSlot, newerSlot } = await twoSlots();
      files.failRead.add(newerSlot);
      expect((await store.clear(KEY)).kind).toBe("failure");
      expect(files.files.has(newerSlot)).toBe(true);
      expect(await store.discard(KEY)).toBe(true);
      expect(files.files.has(olderSlot)).toBe(false);
      expect(files.files.has(newerSlot)).toBe(false);
    });

    it("reports a slot that will not go, or whose remove lied", async () => {
      const { store, files, newerSlot } = await twoSlots();
      files.silentRemove.add(newerSlot);
      expect(await store.discard(KEY)).toBe(false);
      expect(await store.discard("some other key")).toBe(false);
    });
  });

  it("a forged slot with a high sequence number is never taken for the current record: the good one is not the save's target", async () => {
    const { store, files } = rig();
    await store.save(KEY, `${VALUE}-0`);
    const good = slotsHolding(files)[0];
    const other = good === A ? B : A;
    const forged = JSON.parse(files.files.get(good) ?? "{}") as {
      n: number;
      b: string;
    };
    forged.n = 99;
    // Parses, has a plausible blob, and does not authenticate: another record's key and nonce, say.
    forged.b = forged.b.slice(0, -4) + "AAAA";
    files.files.set(other, JSON.stringify(forged));
    // Every write fails: if the good slot were the target it would be removed first and lost.
    files.failWrite.add(A);
    files.failWrite.add(B);
    expect((await store.save(KEY, `${VALUE}-1`)).kind).toBe("failure");
    expect(files.files.has(good)).toBe(true);
    files.failWrite.clear();
    expect(await store.load(KEY)).toEqual({
      kind: "success",
      value: `${VALUE}-0`,
    });
    // And a save that can write lands in the forged slot's place and sequences after the good record.
    expect((await store.save(KEY, `${VALUE}-2`)).kind).toBe("success");
    expect(await store.load(KEY)).toEqual({
      kind: "success",
      value: `${VALUE}-2`,
    });
  });

  it.each([
    ["a remove that fails", (f: FakeFiles, p: string) => f.failRemove.add(p)],
    [
      "a remove that reports success and leaves the file",
      (f: FakeFiles, p: string) => f.silentRemove.add(p),
    ],
  ])(
    "%s on the TARGET slot (where a write cannot replace) fails the save and leaves the current record whole",
    async (_name, stick) => {
      const { store, files } = rig();
      await store.save(KEY, `${VALUE}-0`);
      const current = slotsHolding(files)[0];
      const target = current === A ? B : A;
      files.files.set(target, "older stale file");
      stick(files, target);
      expect((await store.save(KEY, `${VALUE}-1`)).kind).toBe("failure");
      expect(files.files.has(current)).toBe(true);
      files.failRemove.clear();
      files.silentRemove.clear();
      expect(await store.load(KEY)).toEqual({
        kind: "success",
        value: `${VALUE}-0`,
      });
    },
  );

  it("a save that fails after removing its target slot leaves the current record whole and loadable", async () => {
    const { store, files } = rig();
    await store.save(KEY, `${VALUE}-0`);
    const current = slotsHolding(files)[0];
    const target = current === A ? B : A;
    files.files.set(target, "older stale file");
    files.failWrite.add(target);
    expect((await store.save(KEY, `${VALUE}-1`)).kind).toBe("failure");
    expect(files.files.has(current)).toBe(true);
    files.failWrite.clear();
    expect(await store.load(KEY)).toEqual({
      kind: "success",
      value: `${VALUE}-0`,
    });
  });

  it("refuses a nonce it has used before: a repeating random source seals nothing", async () => {
    const { store, crypto, files } = rig();
    const same = new Uint8Array(12).fill(7);
    crypto.scriptedNonces = [same, new Uint8Array(same)];
    expect((await store.save(KEY, VALUE)).kind).toBe("success");
    const writesBefore = files.log.filter((l) => l.startsWith("write ")).length;
    expect((await store.save(KEY, VALUE)).kind).toBe("failure");
    expect(files.log.filter((l) => l.startsWith("write ")).length).toBe(
      writesBefore,
    );
  });

  it("never uses Math.random, in any call", async () => {
    const spy = jest.spyOn(Math, "random");
    try {
      const { store } = rig();
      await store.save(KEY, VALUE);
      await store.load(KEY);
      await store.clear(KEY);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  describe("fails closed when the random source or the key cannot be had", () => {
    it.each([
      ["rejects", () => Promise.reject(new Error("no random"))],
      [
        "throws at once",
        () => {
          throw new Error("no random");
        },
      ],
      ["is too short", () => Promise.resolve(new Uint8Array(8))],
      ["is too long", () => Promise.resolve(new Uint8Array(16))],
      [
        "is not bytes",
        () => Promise.resolve([1, 2, 3] as unknown as Uint8Array),
      ],
    ])("a random source that %s: nothing is written", async (_name, fail) => {
      const { store, crypto, files } = rig();
      crypto.failRandom = fail as () => Promise<Uint8Array>;
      expect((await store.save(KEY, VALUE)).kind).toBe("failure");
      expect(crypto.generateCalls).toBe(0);
      expect(files.files.size).toBe(0);
      expect(files.log.filter((l) => l.startsWith("write "))).toEqual([]);
    });

    it("a key that is not 32 bytes, or cannot be made, or an encrypt that fails, writes nothing", async () => {
      const a = rig();
      a.crypto.failGenerate = () => Promise.resolve(new Uint8Array(16));
      expect((await a.store.save(KEY, VALUE)).kind).toBe("failure");
      const b = rig();
      b.crypto.failGenerate = () => Promise.reject(new Error("no key"));
      expect((await b.store.save(KEY, VALUE)).kind).toBe("failure");
      const c = rig();
      c.crypto.failEncrypt = () => Promise.reject(new Error("no seal"));
      expect((await c.store.save(KEY, VALUE)).kind).toBe("failure");
      const d = rig();
      d.crypto.failEncrypt = () => Promise.resolve(new Uint8Array(4));
      expect((await d.store.save(KEY, VALUE)).kind).toBe("failure");
      for (const { files } of [a, b, c, d]) expect(files.files.size).toBe(0);
    });
  });

  describe("a record that is not whole is signed out, and wiped", () => {
    async function stored() {
      const r = rig();
      await r.store.save(KEY, VALUE);
      const path = slotsHolding(r.files)[0];
      return { ...r, path, record: r.files.files.get(path) as string };
    }
    const mutate = (
      record: string,
      f: (o: Record<string, unknown>) => void,
    ) => {
      const o = JSON.parse(record) as Record<string, unknown>;
      f(o);
      return JSON.stringify(o);
    };
    const flip = (text: string): string => {
      const bytes = unb64(text);
      bytes[bytes.length - 1] = bytes[bytes.length - 1] === 0 ? 1 : 0;
      return base64FromBytes(bytes);
    };

    it.each<[string, (record: string) => string]>([
      ["not JSON", () => "not json"],
      ["an empty file", () => ""],
      ["a JSON array", () => "[]"],
      [
        "an extra key",
        (r) =>
          mutate(r, (o) => {
            o.extra = 1;
          }),
      ],
      [
        "a missing key",
        (r) =>
          mutate(r, (o) => {
            delete o.n;
          }),
      ],
      [
        "another version",
        (r) =>
          mutate(r, (o) => {
            o.v = 2;
          }),
      ],
      [
        "a sequence that is not a positive integer",
        (r) =>
          mutate(r, (o) => {
            o.n = 0;
          }),
      ],
      [
        "a sequence that is a string",
        (r) =>
          mutate(r, (o) => {
            o.n = "1";
          }),
      ],
      [
        "a key that is not base64",
        (r) =>
          mutate(r, (o) => {
            o.k = "***";
          }),
      ],
      [
        "a key of the wrong length",
        (r) =>
          mutate(r, (o) => {
            o.k = base64FromBytes(new Uint8Array(16));
          }),
      ],
      [
        "a blob with another header",
        (r) =>
          mutate(r, (o) => {
            o.b = base64FromBytes(new Uint8Array(40));
          }),
      ],
      [
        "a tag that does not authenticate",
        (r) =>
          mutate(r, (o) => {
            o.b = flip(o.b as string);
          }),
      ],
      [
        "another key",
        (r) =>
          mutate(r, (o) => {
            o.k = base64FromBytes(new Uint8Array(32).fill(1));
          }),
      ],
      ["a torn write", (r) => r.slice(0, Math.floor(r.length / 2))],
    ])("%s", async (_name, damage) => {
      const { store, files, path, record } = await stored();
      files.files.set(path, damage(record));
      expect(await store.load(KEY)).toEqual({ kind: "failure" });
      expect(files.files.has(path)).toBe(false);
      // And the next load is a plain none.
      expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
    });

    it("a blob sealed for another key name does not authenticate (the name is bound as AAD)", async () => {
      const { store, files, crypto } = rig();
      const raw = new Uint8Array(32).fill(3);
      const nonce = new Uint8Array(12).fill(5);
      const sealed = await crypto.encrypt(
        raw,
        nonce,
        aad("other"),
        utf8Bytes(VALUE),
      );
      const blob = new Uint8Array(2 + 12 + sealed.length);
      blob[0] = 1;
      blob[1] = 12;
      blob.set(nonce, 2);
      blob.set(sealed, 14);
      files.files.set(
        A,
        JSON.stringify({
          v: 1,
          n: 1,
          k: base64FromBytes(raw),
          b: base64FromBytes(blob),
        }),
      );
      expect(await store.load(KEY)).toEqual({ kind: "failure" });
      expect(files.files.has(A)).toBe(false);
    });

    it("a value that is not UTF-8 wipes only its own slot, not an older whole one beside it", async () => {
      const { store, files, crypto } = rig();
      await store.save(KEY, VALUE);
      const older = slotsHolding(files)[0];
      const newer = older === A ? B : A;
      const raw = new Uint8Array(32).fill(3);
      const nonce = new Uint8Array(12).fill(5);
      const sealed = await crypto.encrypt(
        raw,
        nonce,
        aad(KEY),
        new Uint8Array([0xff, 0xfe]),
      );
      const blob = new Uint8Array(2 + 12 + sealed.length);
      blob[0] = 1;
      blob[1] = 12;
      blob.set(nonce, 2);
      blob.set(sealed, 14);
      files.files.set(
        newer,
        JSON.stringify({
          v: 1,
          n: 99,
          k: base64FromBytes(raw),
          b: base64FromBytes(blob),
        }),
      );
      expect(await store.load(KEY)).toEqual({ kind: "failure" });
      expect(files.files.has(newer)).toBe(false);
      expect(files.files.has(older)).toBe(true);
    });

    it("a value that is not UTF-8 is a fault too", async () => {
      const { store, files, crypto } = rig();
      const raw = new Uint8Array(32).fill(3);
      const nonce = new Uint8Array(12).fill(5);
      const sealed = await crypto.encrypt(
        raw,
        nonce,
        aad(KEY),
        new Uint8Array([0xff, 0xfe]),
      );
      const blob = new Uint8Array(2 + 12 + sealed.length);
      blob[0] = 1;
      blob[1] = 12;
      blob.set(nonce, 2);
      blob.set(sealed, 14);
      files.files.set(
        A,
        JSON.stringify({
          v: 1,
          n: 1,
          k: base64FromBytes(raw),
          b: base64FromBytes(blob),
        }),
      );
      expect(await store.load(KEY)).toEqual({ kind: "failure" });
      expect(files.files.has(A)).toBe(false);
    });
  });

  // Only a record that does not parse, or whose data does not authenticate, is wiped. Any other
  // fault proves nothing about the record, so the call fails and the record stays.
  describe("a decrypt fault that is not an authentication failure wipes nothing", () => {
    it.each<[string, () => Promise<Uint8Array>]>([
      [
        "a key that would not import",
        () => Promise.reject(new Error("import")),
      ],
      [
        "a builder that would not build",
        () => Promise.reject(new TypeError("builder")),
      ],
      [
        "a platform hiccup",
        () =>
          Promise.reject(
            Object.assign(new Error("hiccup"), {
              name: "InternalNativeOperationError",
            }),
          ),
      ],
      [
        "a SecurityError from somewhere else (not the decrypt call)",
        () =>
          Promise.reject(
            Object.assign(new Error("s"), { name: "SecurityError" }),
          ),
      ],
      [
        "a throw at once",
        () => {
          throw new Error("sync");
        },
      ],
    ])(
      "%s: the call fails, and the record is still there and opens afterwards",
      async (_n, fault) => {
        const { store, files, crypto } = rig();
        await store.save(KEY, VALUE);
        const before = new Map(files.files);
        crypto.failDecrypt = fault;
        expect(await store.load(KEY)).toEqual({ kind: "failure" });
        expect(files.files).toEqual(before);
        crypto.failDecrypt = null;
        expect(await store.load(KEY)).toEqual({
          kind: "success",
          value: VALUE,
        });
      },
    );

    it("an authentication failure wipes the slot, and says signed out", async () => {
      const { store, files, crypto } = rig();
      await store.save(KEY, VALUE);
      crypto.failDecrypt = () => Promise.reject(new AuthenticationFailed());
      expect(await store.load(KEY)).toEqual({ kind: "failure" });
      expect(files.files.size).toBe(0);
    });

    it("a hiccup on one slot beside a damaged other wipes neither", async () => {
      const { store, files, crypto } = rig();
      await store.save(KEY, VALUE);
      const current = slotsHolding(files)[0];
      const other = current === A ? B : A;
      files.files.set(other, "not a record");
      crypto.failDecrypt = () => Promise.reject(new Error("hiccup"));
      expect(await store.load(KEY)).toEqual({ kind: "failure" });
      expect(files.files.has(current) && files.files.has(other)).toBe(true);
    });
  });

  // The platform's output is checked, and a record is only trusted once it has been opened.
  describe("the sealed output is checked before anything replaces the old session", () => {
    it.each<[string, (plainLength: number) => Uint8Array]>([
      ["no tag (as long as the plaintext)", (n) => new Uint8Array(n)],
      ["a tag and a byte too many", (n) => new Uint8Array(n + 17)],
      ["a tag and a byte too few", (n) => new Uint8Array(n + 15)],
      ["nothing", () => new Uint8Array(0)],
    ])(
      "an encrypt that returns %s stores nothing and leaves the old session",
      async (_n, make) => {
        const { store, files, crypto } = rig();
        await store.save(KEY, VALUE);
        const before = new Map(files.files);
        crypto.failEncrypt = () =>
          Promise.resolve(make(utf8Bytes(`${VALUE}-new`).length));
        files.log.length = 0;
        expect((await store.save(KEY, `${VALUE}-new`)).kind).toBe("failure");
        expect(files.files).toEqual(before);
        // Refused on its length alone: nothing was even written.
        expect(files.log.filter((l) => l.startsWith("write "))).toEqual([]);
        crypto.failEncrypt = null;
        expect(await store.load(KEY)).toEqual({
          kind: "success",
          value: VALUE,
        });
      },
    );

    it("an encrypt of the right length that does not open (garbage) is caught by opening the read-back, and the old session stays", async () => {
      const { store, files, crypto } = rig();
      await store.save(KEY, VALUE);
      const current = slotsHolding(files)[0];
      const before = new Map(files.files);
      const n = utf8Bytes(`${VALUE}-new`).length;
      crypto.failEncrypt = () =>
        Promise.resolve(new Uint8Array(n + 16).fill(9));
      expect((await store.save(KEY, `${VALUE}-new`)).kind).toBe("failure");
      // The new slot is removed again; the old one is untouched.
      expect(files.files).toEqual(before);
      expect(files.files.has(current)).toBe(true);
    });

    it("a read-back that opens to something else is refused", async () => {
      const { store, files, crypto } = rig();
      await store.save(KEY, VALUE);
      const before = new Map(files.files);
      const real = crypto.encrypt.bind(crypto);
      crypto.encrypt = (key, nonce, aadBytes, _plain) =>
        real(
          key,
          nonce,
          aadBytes,
          utf8Bytes("some other value of the same size"),
        );
      expect((await store.save(KEY, "x".repeat(33))).kind).toBe("failure");
      expect(files.files).toEqual(before);
    });

    it("the old record is removed only after the new one has been opened", async () => {
      const { store, files, crypto } = rig();
      await store.save(KEY, VALUE);
      files.log.length = 0;
      const calls = crypto.decryptCalls;
      await store.save(KEY, `${VALUE}-new`);
      // One open of the current record (to know it authenticates), one of the new record (read back).
      expect(crypto.decryptCalls).toBe(calls + 2);
      const ops = files.log.filter((l) => /^(write|remove) /.test(l));
      expect(ops[ops.length - 1].startsWith("remove ")).toBe(true);
    });
  });

  it("a clear whose key-value blob cannot be removed is a failed clear (the older session could come back)", async () => {
    const { store, files, kv } = rig();
    await store.save(KEY, VALUE);
    kv.values.set(SESSION_STORAGE_KEY, "older blob");
    kv.failRemove = true;
    expect((await store.clear(KEY)).kind).toBe("failure");
    // The files still went.
    expect(files.files.size).toBe(0);
  });

  describe("no partial write", () => {
    it("a write that comes out torn is read back, refused and removed, and the session that was there stays", async () => {
      const { store, files } = rig();
      await store.save(KEY, VALUE);
      const current = slotsHolding(files)[0];
      const other = current === A ? B : A;
      files.tearWrite.set(other, 20);
      expect((await store.save(KEY, `${VALUE}-new`)).kind).toBe("failure");
      expect(files.files.has(other)).toBe(false);
      expect(await store.load(KEY)).toEqual({ kind: "success", value: VALUE });
    });

    it("a torn record left by a crash beside a whole one is wiped and the whole one is the session", async () => {
      const { store, files } = rig();
      await store.save(KEY, VALUE);
      const current = slotsHolding(files)[0];
      const other = current === A ? B : A;
      files.files.set(other, (files.files.get(current) as string).slice(0, 30));
      expect(await store.load(KEY)).toEqual({ kind: "success", value: VALUE });
      expect(files.files.has(other)).toBe(false);
    });

    it("the old record goes only after the new one is written and read back", async () => {
      const { store, files } = rig();
      await store.save(KEY, VALUE);
      files.log.length = 0;
      await store.save(KEY, `${VALUE}-new`);
      const ops = files.log.filter((l) => /^(write|read|remove) /.test(l));
      const written = ops.findIndex((l) => l.startsWith("write "));
      const readBack = ops.findIndex(
        (l, i) => i > written && l.startsWith("read "),
      );
      const removedOld = ops.findIndex(
        (l, i) => i > readBack && l.startsWith("remove "),
      );
      expect([written, readBack, removedOld].every((i) => i >= 0)).toBe(true);
      expect(written).toBeLessThan(readBack);
      expect(readBack).toBeLessThan(removedOld);
    });

    it("an old record that cannot be removed stays, and the higher sequence wins on load", async () => {
      const { store, files } = rig();
      await store.save(KEY, VALUE);
      const first = slotsHolding(files)[0];
      files.failRemove.add(first);
      expect((await store.save(KEY, `${VALUE}-new`)).kind).toBe("success");
      expect(files.files.has(A) && files.files.has(B)).toBe(true);
      expect(await store.load(KEY)).toEqual({
        kind: "success",
        value: `${VALUE}-new`,
      });
    });

    it("a write that fails leaves the session that was there", async () => {
      const { store, files } = rig();
      await store.save(KEY, VALUE);
      const current = slotsHolding(files)[0];
      files.failWrite.add(current === A ? B : A);
      expect((await store.save(KEY, `${VALUE}-new`)).kind).toBe("failure");
      expect(await store.load(KEY)).toEqual({ kind: "success", value: VALUE });
    });
  });

  it("a slot the platform cannot read decides nothing: the call fails and nothing is wiped", async () => {
    const { store, files } = rig();
    await store.save(KEY, VALUE);
    const current = slotsHolding(files)[0];
    files.failRead.add(current);
    expect(await store.load(KEY)).toEqual({ kind: "failure" });
    expect(files.files.has(current)).toBe(true);
    // And a save with the state unknown writes nothing.
    const before = new Map(files.files);
    expect((await store.save(KEY, `${VALUE}-new`)).kind).toBe("failure");
    expect(files.files).toEqual(before);
    files.failRead.clear();
    files.failExists.add(current);
    expect(await store.load(KEY)).toEqual({ kind: "failure" });
  });

  describe("clear", () => {
    it("removes the record and its key, and the blob an older launch left in the key-value store", async () => {
      const { store, files, kv } = rig();
      await store.save(KEY, VALUE);
      kv.values.set(SESSION_STORAGE_KEY, "older blob");
      expect(await store.clear(KEY)).toEqual({
        kind: "success",
        value: undefined,
      });
      expect(files.files.size).toBe(0);
      expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
      expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
    });

    it("a file that will not go fails the clear and stays (there is no blanking of it: a write cannot replace on the stick)", async () => {
      const { store, files } = rig();
      await store.save(KEY, VALUE);
      const current = slotsHolding(files)[0];
      files.failRemove.add(current);
      expect((await store.clear(KEY)).kind).toBe("failure");
      expect(files.files.get(current)).not.toBe("");
      expect(files.files.has(current)).toBe(true);
    });

    it("clearing nothing is a success", async () => {
      const { store } = rig();
      expect((await store.clear(KEY)).kind).toBe("success");
    });
  });

  it("an explicit save also removes the blob an older launch left in the key-value store", async () => {
    const { store, kv } = rig();
    kv.values.set(SESSION_STORAGE_KEY, "older blob");
    await store.save(KEY, VALUE);
    expect(kv.values.has(SESSION_STORAGE_KEY)).toBe(false);
  });

  it("answers failure for any key name but the session's, and touches nothing", async () => {
    const { store, files, crypto } = rig();
    expect((await store.save("other", VALUE)).kind).toBe("failure");
    expect((await store.load("other")).kind).toBe("failure");
    expect((await store.clear("other")).kind).toBe("failure");
    expect(files.log).toEqual([]);
    expect(crypto.randomCalls).toBe(0);
  });

  it("logs nothing and prints as a constant", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map(
      (m) => jest.spyOn(console, m).mockImplementation(() => undefined),
    );
    try {
      const { store, crypto, files } = rig();
      await store.save(KEY, VALUE);
      files.files.set(A, "garbage");
      files.files.set(B, "garbage");
      await store.load(KEY);
      crypto.failRandom = () => Promise.reject(new Error(TOKEN));
      await store.save(KEY, VALUE);
      await store.clear(KEY);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
      expect(String(store)).toBe("CryptoFileSessionStore");
      expect(JSON.stringify(store)).not.toContain(TOKEN);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});
