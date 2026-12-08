// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The Kids Mode lock's platform ports' call shapes (docs/design/kids-lock-pin-storage.md) against a fake `keplercrypto` module, and the
// core lock running over them. What the real turbo module does is a device check (listed in the PR body). Test values only.

import {
  PinHasher,
  PinKidsLock,
  keyValueKidsLockStore,
  type KeyValuePort,
} from "@stationbreak/core";
import { jsLockClock } from "./kidsLockPlatform";
import { findPbkdfPort, pbkdfPortOf } from "./pbkdfPort";

type Any = Record<string, unknown>;

function fakeKeplerCrypto(
  over: {
    digests?: string[];
    random?: () => Promise<unknown>;
    bitsLength?: number;
    failBuild?: boolean;
  } = {},
) {
  const log: string[] = [];
  const seen: {
    raw?: Uint8Array;
    purposes?: unknown;
    exportable?: unknown;
    salt?: Uint8Array;
    iterations?: unknown;
    hash?: unknown;
    length?: number;
  } = {};
  const digests = (over.digests ?? ["Sha256", "Sha384", "Sha512"]).map(
    (name) => ({ name }),
  );
  const kc = {
    KeyPurpose: { DERIVE: "DERIVE", ENCRYPT: "ENCRYPT", DECRYPT: "DECRYPT" },
    Crypto: class {},
  } as Any;
  const crypto = {
    getSupportedDigestAlgorithms: () => digests,
    getRandom:
      over.random ??
      ((length: number) =>
        Promise.resolve(Array.from({ length }, (_, i) => (i * 7 + 3) & 255))),
    makeSymmetricKeyBuilder: () => ({
      set purposes(v: unknown) {
        seen.purposes = v;
        log.push("purposes");
      },
      set exportable(v: unknown) {
        seen.exportable = v;
        log.push("exportable");
      },
      buildFromRaw: (raw: ArrayBuffer) => {
        log.push("buildFromRaw");
        if (over.failBuild === true)
          return Promise.reject(new Error("invalid key size"));
        seen.raw = Uint8Array.from(new Uint8Array(raw));
        return Promise.resolve({ secret: true });
      },
    }),
    makePbkdf2ContextBuilder: () => ({
      set hashAlgorithm(v: unknown) {
        seen.hash = v;
        log.push("hash");
      },
      set salt(v: ArrayBuffer) {
        seen.salt = new Uint8Array(v);
        log.push("salt");
      },
      set iterations(v: unknown) {
        seen.iterations = v;
        log.push("iterations");
      },
      buildKeyDerivationContext: (secret: unknown) => {
        log.push("context");
        expect(secret).toEqual({ secret: true });
        return {
          deriveBits: (length: number) => {
            log.push("deriveBits");
            seen.length = length;
            const out = new Uint8Array(over.bitsLength ?? length).map(
              (_, i) =>
                (seen.raw?.[i % 4] ?? 0) + (seen.salt?.[i % 16] ?? 0) + i,
            );
            return Promise.resolve(out.buffer);
          },
        };
      },
    }),
  };
  return { kc: kc as never, crypto: crypto as never, log, seen, digests };
}

describe("the PBKDF2 port over keplercrypto", () => {
  it("lists only the digests the platform lists, by their names, case and hyphen aside", async () => {
    expect(
      await pbkdfPortOf(...pair(fakeKeplerCrypto())).supportedAlgs(),
    ).toEqual(["sha256"]);
    expect(
      await pbkdfPortOf(
        ...pair(fakeKeplerCrypto({ digests: ["SHA-1", "Sha256"] })),
      ).supportedAlgs(),
    ).toEqual(["sha1", "sha256"]);
    expect(
      await pbkdfPortOf(
        ...pair(fakeKeplerCrypto({ digests: ["Sha1"] })),
      ).supportedAlgs(),
    ).toEqual(["sha1"]);
    expect(
      await pbkdfPortOf(
        ...pair(fakeKeplerCrypto({ digests: ["Sha384", "Sha512"] })),
      ).supportedAlgs(),
    ).toEqual([]);
  });

  it("derives through the documented calls: a DERIVE-only, non-exportable key from the PIN's ASCII bytes, the listed digest, the salt, the rounds, deriveBits(length)", async () => {
    const fake = fakeKeplerCrypto({ digests: ["Sha1", "Sha256"] });
    const salt = new Uint8Array(16).map((_, i) => i + 1);
    const out = await pbkdfPortOf(...pair(fake)).derive(
      "sha1",
      "1234",
      salt,
      10_000,
      20,
    );
    expect(out.length).toBe(20);
    expect(fake.log).toEqual([
      "purposes",
      "exportable",
      "buildFromRaw",
      "hash",
      "salt",
      "iterations",
      "context",
      "deriveBits",
    ]);
    expect(fake.seen.purposes).toEqual(["DERIVE"]);
    expect(fake.seen.exportable).toBe(false);
    expect(Array.from(fake.seen.raw ?? [])).toEqual([49, 50, 51, 52]);
    expect(fake.seen.hash).toBe(fake.digests[0]);
    expect(Array.from(fake.seen.salt ?? [])).toEqual(Array.from(salt));
    expect([fake.seen.iterations, fake.seen.length]).toEqual([10_000, 20]);
  });

  it("uses the digest the record names, and refuses one the platform does not list", async () => {
    const fake = fakeKeplerCrypto({ digests: ["Sha256"] });
    const port = pbkdfPortOf(...pair(fake));
    await port.derive("sha256", "1234", new Uint8Array(16), 10_000, 20);
    expect(fake.seen.hash).toBe(fake.digests[0]);
    await expect(
      port.derive("sha1", "1234", new Uint8Array(16), 10_000, 20),
    ).rejects.toThrow("digest not supported");
  });

  it("rejects bytes of another length than asked, and a platform that refuses the key", async () => {
    await expect(
      pbkdfPortOf(...pair(fakeKeplerCrypto({ bitsLength: 19 }))).derive(
        "sha256",
        "1234",
        new Uint8Array(16),
        10_000,
        20,
      ),
    ).rejects.toThrow("derived length");
    await expect(
      pbkdfPortOf(...pair(fakeKeplerCrypto({ failBuild: true }))).derive(
        "sha256",
        "1234",
        new Uint8Array(16),
        10_000,
        20,
      ),
    ).rejects.toThrow("invalid key size");
  });

  it("random bytes come from Crypto.getRandom, checked byte by byte", async () => {
    const port = pbkdfPortOf(...pair(fakeKeplerCrypto()));
    expect((await port.randomBytes(16)).length).toBe(16);
    for (const bad of [
      [1, 2],
      Array.from({ length: 16 }, () => 256),
      Array.from({ length: 16 }, () => 1.5),
      "x",
      null,
    ]) {
      await expect(
        pbkdfPortOf(
          ...pair(fakeKeplerCrypto({ random: () => Promise.resolve(bad) })),
        ).randomBytes(16),
      ).rejects.toThrow();
    }
    await expect(
      pbkdfPortOf(
        ...pair(
          fakeKeplerCrypto({ random: () => Promise.reject(new Error("no")) }),
        ),
      ).randomBytes(16),
    ).rejects.toThrow();
  });

  it("findPbkdfPort never throws", () => {
    expect(() => findPbkdfPort()).not.toThrow();
  });
});

describe("the clocks", () => {
  it("are the epoch clock, a monotonic reading, and a session id of 32 lowercase hex characters", () => {
    const clock = jsLockClock();
    expect(clock.sessionId).toMatch(/^[0-9a-f]{32}$/);
    expect(Math.abs(clock.wallMs() - Date.now())).toBeLessThan(1_000);
    expect(typeof clock.monotonicMs()).toBe("number");
  });
  it("give a different session id when the run started at another time", () => {
    const now = jest.spyOn(Date, "now");
    try {
      now.mockReturnValue(1_700_000_000_000);
      const a = jsLockClock().sessionId;
      now.mockReturnValue(1_700_000_000_001);
      expect(jsLockClock().sessionId).not.toBe(a);
    } finally {
      now.mockRestore();
    }
  });
});

describe("the core lock over the platform ports (the wiring the PIN pad gets)", () => {
  it("sets a PIN, checks it, keeps it only as a hash, and locks out after five wrong ones", async () => {
    const data = new Map<string, string>();
    const kv: KeyValuePort = {
      getItem: (k) => Promise.resolve(data.get(k) ?? null),
      setItem: (k, v) => Promise.resolve(data.set(k, v)).then(() => undefined),
      removeItem: (k) => Promise.resolve(data.delete(k)).then(() => undefined),
    };
    const fake = fakeKeplerCrypto({ digests: ["Sha1"] });
    const lock = new PinKidsLock(
      keyValueKidsLockStore(kv),
      jsLockClock(),
      new PinHasher(pbkdfPortOf(...pair(fake))),
    );
    expect(await lock.setPin("1234")).toEqual({ kind: "ok" });
    for (const text of data.values()) expect(text).not.toContain("1234");
    expect(
      JSON.parse(data.get("stationbreak.kidslock.v1") ?? "{}"),
    ).toMatchObject({ v: 1, pin: { alg: "sha1", iterations: 10_000 } });
    expect(await lock.verify("1234")).toEqual({ kind: "ok" });
    for (let i = 0; i < 4; i++)
      expect((await lock.verify("0000")).kind).toBe("wrong");
    expect((await lock.verify("0000")).kind).toBe("lockedOut");
    expect((await lock.verify("1234")).kind).toBe("lockedOut");
  });
});

function pair(fake: { kc: never; crypto: never }): [never, never] {
  return [fake.kc, fake.crypto];
}
