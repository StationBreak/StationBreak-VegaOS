// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The real ports' call shapes (docs/design/secret-store.md §4b) against fake `keplercrypto` and `kepler-file-system`
// modules. What the real turbo modules do is a device check. Synthetic values only.

import { AuthenticationFailed } from "./cryptoFileStore";
import { filePortOf, type FileSystemModule } from "../platform/filePort";
import { cryptoPortOf, findCryptoPorts } from "./keplerCryptoPorts";

type Any = Record<string, unknown>;

interface NodeCipher {
  setAAD(b: Uint8Array): void;
  update(b: Uint8Array): Uint8Array;
  final(): Uint8Array;
  getAuthTag(): Uint8Array;
  setAuthTag(b: Uint8Array): void;
}
const nodeCrypto = jest.requireActual<{
  createCipheriv(alg: string, key: Uint8Array, iv: Uint8Array): NodeCipher;
  createDecipheriv(alg: string, key: Uint8Array, iv: Uint8Array): NodeCipher;
}>("crypto");
declare const Buffer: {
  concat(list: Uint8Array[]): Uint8Array;
};

const named = (name: string, message = name) =>
  Object.assign(new Error(message), { name });

/**
 * A `keplercrypto` module whose calls are recorded. It has NO module-level getRandom, as the real one has none. Its GCM is
 * as strict as the stick's: `ivSize` reports 1 by default (what the stick reports, #262), any iv but 12 bytes is refused
 * (InvalidArgumentError "Unsupported IV length"), the seal is real AES-256-GCM, and a wrong key, iv, additional data or
 * tag is a SecurityError "Decryption failed", so a port that mixes them up is caught.
 */
function fakeKeplerCrypto(
  over: { random?: () => Promise<unknown>; ivSize?: number } = {},
) {
  const log: string[] = [];
  const set: Record<string, unknown> = {};
  const state: {
    key?: { raw: Uint8Array };
    iv?: Uint8Array;
    aad?: Uint8Array;
  } = {};
  const checkedIv = (): Uint8Array => {
    if (state.iv === undefined || state.iv.length !== 12) {
      throw named("InvalidArgumentError", "Unsupported IV length");
    }
    return state.iv;
  };
  const gcm = {
    get ivSize() {
      return "ivSize" in over ? over.ivSize : 1;
    },
    set key(k: unknown) {
      log.push("gcm.key");
      set.key = k;
      state.key = k as { raw: Uint8Array };
    },
    set iv(v: ArrayBuffer) {
      log.push("gcm.iv");
      set.iv = new Uint8Array(v);
      state.iv = new Uint8Array(v);
    },
    set additionalData(v: ArrayBuffer) {
      log.push("gcm.aad");
      set.aad = new Uint8Array(v);
      state.aad = new Uint8Array(v);
    },
    set tagLength(v: number) {
      log.push("gcm.tag");
      set.tag = v;
    },
    buildEncryptionContext: () => ({
      encrypt: async (p: ArrayBuffer) => {
        log.push("encrypt");
        const cipher = nodeCrypto.createCipheriv(
          "aes-256-gcm",
          state.key?.raw ?? new Uint8Array(32),
          checkedIv(),
        );
        cipher.setAAD(state.aad ?? new Uint8Array(0));
        const body = Buffer.concat([
          cipher.update(new Uint8Array(p)),
          cipher.final(),
        ]);
        const out = Buffer.concat([body, cipher.getAuthTag()]);
        return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
      },
    }),
    buildDecryptionContext: () => ({
      decrypt: async (c: ArrayBuffer) => {
        log.push("decrypt");
        const sealed = new Uint8Array(c);
        try {
          const decipher = nodeCrypto.createDecipheriv(
            "aes-256-gcm",
            state.key?.raw ?? new Uint8Array(32),
            checkedIv(),
          );
          decipher.setAAD(state.aad ?? new Uint8Array(0));
          decipher.setAuthTag(sealed.slice(sealed.length - 16));
          const out = Buffer.concat([
            decipher.update(sealed.slice(0, sealed.length - 16)),
            decipher.final(),
          ]);
          return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
        } catch (rejection) {
          if (
            (rejection as { name?: string }).name === "InvalidArgumentError"
          ) {
            throw rejection;
          }
          throw named("SecurityError", "Decryption failed");
        }
      },
    }),
  };
  const builders: Any[] = [];
  const crypto = {
    getRandom: jest.fn(
      over.random ?? (async () => Array.from({ length: 12 }, (_, i) => i)),
    ),
    getSymmetricAlgorithmByName: (n: string) => `alg:${n}`,
    makeSymmetricKeyBuilder: () => {
      const b: Any = {};
      builders.push(b);
      return {
        set exportable(v: boolean) {
          b.exportable = v;
        },
        set purposes(v: unknown) {
          b.purposes = v;
        },
        set bits(v: number) {
          b.bits = v;
        },
        buildGenerated: async () => ({
          exportRaw: async () => new Uint8Array(32).fill(4).buffer,
        }),
        buildFromRaw: async (raw: ArrayBuffer) => ({
          raw: new Uint8Array(raw),
        }),
      };
    },
    makeGcmCipherContextBuilder: (algo: string) => {
      log.push(`gcm:${algo}`);
      return gcm;
    },
  };
  const module = {
    SymmetricAlgorithm: { AES256: "Aes256" },
    KeyPurpose: { ENCRYPT: "ENCRYPT", DECRYPT: "DECRYPT" },
    Crypto: class {},
  };
  return {
    module: module as never,
    crypto: crypto as never,
    raw: crypto,
    log,
    set,
    builders,
  };
}

describe("cryptoPortOf", () => {
  it("takes randomness from the Crypto INSTANCE's getRandom, validated, and from nowhere else", async () => {
    const spy = jest.spyOn(Math, "random");
    try {
      const k = fakeKeplerCrypto();
      const port = cryptoPortOf(k.module, k.crypto);
      expect((k.module as unknown as Any).getRandom).toBeUndefined();
      expect([...(await port.randomBytes(12))]).toEqual([
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
      ]);
      expect(k.raw.getRandom).toHaveBeenCalledWith(12);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it.each<[string, () => Promise<unknown>]>([
    ["rejects", () => Promise.reject(new Error("x"))],
    ["is not an array", () => Promise.resolve("abc")],
    ["is the wrong length", () => Promise.resolve([1, 2, 3])],
    [
      "has a value over 255",
      () => Promise.resolve(Array.from({ length: 12 }, () => 256)),
    ],
    [
      "has a negative value",
      () => Promise.resolve(Array.from({ length: 12 }, () => -1)),
    ],
    [
      "has a fraction",
      () => Promise.resolve(Array.from({ length: 12 }, () => 1.5)),
    ],
    [
      "has a non-number",
      () => Promise.resolve(Array.from({ length: 12 }, () => "1")),
    ],
  ])("a getRandom that %s gives no bytes", async (_n, random) => {
    const k = fakeKeplerCrypto({ random });
    await expect(
      cryptoPortOf(k.module, k.crypto).randomBytes(12),
    ).rejects.toBeDefined();
  });

  it("a Crypto with no getRandom gives no bytes", async () => {
    const k = fakeKeplerCrypto();
    (k.raw as unknown as Any).getRandom = undefined;
    await expect(
      cryptoPortOf(k.module, k.crypto).randomBytes(12),
    ).rejects.toBeDefined();
  });

  it("generates an exportable 256-bit key for encrypt and decrypt and returns its raw bytes", async () => {
    const k = fakeKeplerCrypto();
    const key = await cryptoPortOf(k.module, k.crypto).generateKey();
    expect(key).toHaveLength(32);
    expect(k.builders[0]).toEqual({
      exportable: true,
      purposes: ["ENCRYPT", "DECRYPT"],
      bits: 256,
    });
  });

  it("seals with AES-256 GCM: the key imported, the nonce as iv, the key name as additional data, a 128-bit tag", async () => {
    const k = fakeKeplerCrypto();
    const port = cryptoPortOf(k.module, k.crypto);
    const nonce = new Uint8Array(12).fill(5);
    const aad = new Uint8Array([1, 2, 3]);
    const sealed = await port.encrypt(
      new Uint8Array(32).fill(4),
      nonce,
      aad,
      new Uint8Array([7, 7]),
    );
    expect(sealed).toHaveLength(2 + 16);
    expect(k.log).toContain("gcm:alg:Aes256");
    expect(k.set.iv).toEqual(nonce);
    expect(k.set.aad).toEqual(aad);
    expect(k.set.tag).toBe(128);
    // The imported key is not exportable again.
    expect(k.builders[0].exportable).toBe(false);
    const opened = await port.decrypt(
      new Uint8Array(32).fill(4),
      nonce,
      aad,
      sealed,
    );
    expect([...opened]).toEqual([7, 7]);
  });

  describe("decrypt faults", () => {
    const sealedBytes = new Uint8Array(20);
    const key = new Uint8Array(32);
    const nonce = new Uint8Array(12);
    const aad = new Uint8Array(1);

    it("the decrypt call's own SecurityError is an authentication failure", async () => {
      const k = fakeKeplerCrypto();
      const gcm = (
        k.crypto as unknown as { makeGcmCipherContextBuilder(a: string): Any }
      ).makeGcmCipherContextBuilder("x");
      (
        gcm as { buildDecryptionContext: () => unknown }
      ).buildDecryptionContext = () => ({
        decrypt: () => Promise.reject(named("SecurityError")),
      });
      await expect(
        cryptoPortOf(k.module, k.crypto).decrypt(key, nonce, aad, sealedBytes),
      ).rejects.toBeInstanceOf(AuthenticationFailed);
    });

    it.each([
      "InternalNativeOperationError",
      "AccessDeniedError",
      "InvalidArgumentError",
      "NotSupportedError",
      "Error",
    ])(
      "a %s from the decrypt call is not an authentication failure",
      async (name) => {
        const k = fakeKeplerCrypto();
        const gcm = (
          k.crypto as unknown as { makeGcmCipherContextBuilder(a: string): Any }
        ).makeGcmCipherContextBuilder("x");
        (
          gcm as { buildDecryptionContext: () => unknown }
        ).buildDecryptionContext = () => ({
          decrypt: () => Promise.reject(named(name)),
        });
        const result = cryptoPortOf(k.module, k.crypto).decrypt(
          key,
          nonce,
          aad,
          sealedBytes,
        );
        await expect(result).rejects.toBeDefined();
        await expect(result).rejects.not.toBeInstanceOf(AuthenticationFailed);
      },
    );

    describe("the optional fault observer (the debug probe's eyes; it changes nothing the port does)", () => {
      const withDecryptFault = (fault: Error) => {
        const k = fakeKeplerCrypto();
        const gcm = (
          k.crypto as unknown as { makeGcmCipherContextBuilder(a: string): Any }
        ).makeGcmCipherContextBuilder("x");
        (
          gcm as { buildDecryptionContext: () => unknown }
        ).buildDecryptionContext = () => ({
          decrypt: () => Promise.reject(fault),
        });
        return k;
      };

      it("is told where a decrypt rejection came from, and the same error still comes out", async () => {
        const fault = named("OperationError");
        const k = withDecryptFault(fault);
        const seen: unknown[][] = [];
        const port = cryptoPortOf(k.module, k.crypto, (...a) => seen.push(a));
        await expect(port.decrypt(key, nonce, aad, sealedBytes)).rejects.toBe(
          fault,
        );
        expect(seen).toEqual([["decrypt", fault]]);
      });

      it("is told of the SecurityError too, while the port still reports an authentication failure", async () => {
        const fault = named("SecurityError");
        const k = withDecryptFault(fault);
        const seen: unknown[][] = [];
        const port = cryptoPortOf(k.module, k.crypto, (...a) => seen.push(a));
        await expect(
          port.decrypt(key, nonce, aad, sealedBytes),
        ).rejects.toBeInstanceOf(AuthenticationFailed);
        expect(seen).toEqual([["decrypt", fault]]);
      });

      it("says build for a fault importing the key or building the context", async () => {
        const k = fakeKeplerCrypto();
        const fault = named("DataError");
        const real = (k.crypto as unknown as { makeSymmetricKeyBuilder(): Any })
          .makeSymmetricKeyBuilder;
        (
          k.crypto as unknown as { makeSymmetricKeyBuilder: () => unknown }
        ).makeSymmetricKeyBuilder = () => ({
          ...(real() as object),
          set exportable(_v: boolean) {},
          set purposes(_v: unknown) {},
          buildFromRaw: () => Promise.reject(fault),
        });
        const seen: unknown[][] = [];
        const port = cryptoPortOf(k.module, k.crypto, (...a) => seen.push(a));
        await expect(port.decrypt(key, nonce, aad, sealedBytes)).rejects.toBe(
          fault,
        );
        expect(seen).toEqual([["build", fault]]);
      });

      it("says ivsize for the port's own nonce-length refusal", async () => {
        const k = fakeKeplerCrypto();
        const seen: unknown[][] = [];
        const port = cryptoPortOf(k.module, k.crypto, (...a) => seen.push(a));
        await expect(
          port.decrypt(key, new Uint8Array(11), aad, sealedBytes),
        ).rejects.toBeDefined();
        expect(seen.map((s) => s[0])).toEqual(["ivsize"]);
      });

      it("a SecurityError from building the decryption context is a build fault, not an authentication failure", async () => {
        const k = fakeKeplerCrypto();
        const fault = named("SecurityError");
        const gcm = (
          k.crypto as unknown as { makeGcmCipherContextBuilder(a: string): Any }
        ).makeGcmCipherContextBuilder("x");
        (
          gcm as { buildDecryptionContext: () => unknown }
        ).buildDecryptionContext = () => {
          throw fault;
        };
        const seen: unknown[][] = [];
        const port = cryptoPortOf(k.module, k.crypto, (...a) => seen.push(a));
        const result = port.decrypt(key, nonce, aad, sealedBytes);
        await expect(result).rejects.toBe(fault);
        expect(seen).toEqual([["build", fault]]);
      });

      it("a port made without an observer behaves as before", async () => {
        const k = withDecryptFault(named("OperationError"));
        await expect(
          cryptoPortOf(k.module, k.crypto).decrypt(
            key,
            nonce,
            aad,
            sealedBytes,
          ),
        ).rejects.toBeDefined();
      });
    });

    it("a SecurityError while importing the key is not an authentication failure", async () => {
      const k = fakeKeplerCrypto();
      const real = (k.crypto as unknown as { makeSymmetricKeyBuilder(): Any })
        .makeSymmetricKeyBuilder;
      (
        k.crypto as unknown as { makeSymmetricKeyBuilder: () => unknown }
      ).makeSymmetricKeyBuilder = () => ({
        ...(real() as object),
        set exportable(_v: boolean) {},
        set purposes(_v: unknown) {},
        buildFromRaw: () => Promise.reject(named("SecurityError")),
      });
      const result = cryptoPortOf(k.module, k.crypto).decrypt(
        key,
        nonce,
        aad,
        sealedBytes,
      );
      await expect(result).rejects.toBeDefined();
      await expect(result).rejects.not.toBeInstanceOf(AuthenticationFailed);
    });
  });

  it("a wrong key, nonce, additional data or tag, or one flipped bit, is an authentication failure, never plaintext", async () => {
    const k = fakeKeplerCrypto();
    const port = cryptoPortOf(k.module, k.crypto);
    const key = new Uint8Array(32).fill(4);
    const nonce = new Uint8Array(12).fill(5);
    const aad = new Uint8Array([1, 2, 3]);
    const sealed = await port.encrypt(
      key,
      nonce,
      aad,
      new Uint8Array([7, 7, 7]),
    );
    const flipped = (bytes: Uint8Array, at: number) => {
      const copy = bytes.slice();
      copy[at] = (copy[at] + 1) % 256;
      return copy;
    };
    for (const [name, args] of [
      ["key", [flipped(key, 0), nonce, aad, sealed]],
      [
        "nonce (byte 12 of the iv only)",
        [key, flipped(nonce, 11), aad, sealed],
      ],
      ["nonce (first byte)", [key, flipped(nonce, 0), aad, sealed]],
      ["additional data", [key, nonce, new Uint8Array([1, 2, 4]), sealed]],
      ["ciphertext", [key, nonce, aad, flipped(sealed, 0)]],
      ["tag", [key, nonce, aad, flipped(sealed, sealed.length - 1)]],
      ["short tag", [key, nonce, aad, sealed.slice(0, sealed.length - 4)]],
    ] as const) {
      await expect(
        port.decrypt(
          ...(args as [Uint8Array, Uint8Array, Uint8Array, Uint8Array]),
        ),
      ).rejects.toBeInstanceOf(AuthenticationFailed);
      expect(name).toBeTruthy();
    }
  });

  it("a nonce that is not 12 bytes is refused before any key reaches the platform", async () => {
    for (const length of [0, 1, 11, 13]) {
      const k = fakeKeplerCrypto();
      await expect(
        cryptoPortOf(k.module, k.crypto).encrypt(
          new Uint8Array(32),
          new Uint8Array(length),
          new Uint8Array(1),
          new Uint8Array(1),
        ),
      ).rejects.toBeDefined();
      expect(k.builders).toHaveLength(0);
    }
  });

  it("seals nothing when the nonce is not 12 bytes, whatever the platform's iv size says", async () => {
    for (const length of [0, 1, 11, 13, 16]) {
      const k = fakeKeplerCrypto();
      await expect(
        cryptoPortOf(k.module, k.crypto).encrypt(
          new Uint8Array(32),
          new Uint8Array(length),
          new Uint8Array(1),
          new Uint8Array(1),
        ),
      ).rejects.toBeDefined();
      expect(k.log).not.toContain("encrypt");
    }
  });

  // On the Fire TV stick `gcm.ivSize` reports 1, not an iv length (measured, #262): it must not stop a 12-byte nonce.
  it.each([1, 16, 0, undefined as unknown as number])(
    "seals and opens a 12-byte nonce when the platform reports iv size %s",
    async (ivSize) => {
      const k = fakeKeplerCrypto({ ivSize });
      const port = cryptoPortOf(k.module, k.crypto);
      const sealed = await port.encrypt(
        new Uint8Array(32),
        new Uint8Array(12),
        new Uint8Array(1),
        new Uint8Array(5),
      );
      expect(sealed.length).toBe(5 + 16);
      expect(k.log).toContain("encrypt");
      await port.decrypt(
        new Uint8Array(32),
        new Uint8Array(12),
        new Uint8Array(1),
        sealed,
      );
      expect(k.log).toContain("decrypt");
    },
  );
});

describe("filePortOf", () => {
  it("reads and writes UTF-8 text and removes by path", async () => {
    const calls: unknown[][] = [];
    const fs: FileSystemModule = {
      exists: async (p) => {
        calls.push(["exists", p]);
        return true;
      },
      readFileAsString: async (p, e) => {
        calls.push(["read", p, e]);
        return "text";
      },
      writeStringToFile: async (p, c, e) => {
        calls.push(["write", p, c, e]);
        return c.length;
      },
      removeFile: async (p) => {
        calls.push(["remove", p]);
      },
    };
    const port = filePortOf(fs);
    expect(await port.exists("/data/x")).toBe(true);
    expect(await port.read("/data/x")).toBe("text");
    await port.write("/data/x", "abc");
    await port.remove("/data/x");
    expect(calls).toEqual([
      ["exists", "/data/x"],
      ["read", "/data/x", "UTF-8"],
      ["write", "/data/x", "abc", "UTF-8"],
      ["remove", "/data/x"],
    ]);
  });
});

// The two packages are real dependencies, so they are mocked WITHOUT `{ virtual: true }`. A virtual mock is registered under
// an id of its own, but jest-resolve caches a module's id by (requiring file, name) for the whole worker, across test files:
// if an earlier file in the same worker had already required the real package from `keplerCryptoPorts.ts`, the cached id
// was the real path, the virtual mock was never consulted, and the real package (which throws without its native part) was
// loaded: "gives both ports" failed in about one full run in ten. A non-virtual mock is registered under the resolved path,
// the same id whoever asks first.
describe("findCryptoPorts", () => {
  afterEach(() => {
    jest.resetModules();
    // A doMock outlives resetModules: the next test must see the real package until it registers its own.
    jest.dontMock("@amazon-devices/keplercrypto");
    jest.dontMock("@amazon-devices/kepler-file-system");
  });

  it("a mock registered after the real package was already required here is still the one used", () => {
    // The real package, required first (as an earlier test file in the same worker may have): no native part, so null.
    const first = require("./keplerCryptoPorts") as {
      findCryptoPorts: typeof findCryptoPorts;
    };
    expect(first.findCryptoPorts()).toBeNull();
    jest.resetModules();
    jest.doMock("@amazon-devices/keplercrypto", () => ({
      Crypto: class {},
      SymmetricAlgorithm: { AES256: "Aes256" },
      KeyPurpose: { ENCRYPT: "E", DECRYPT: "D" },
    }));
    jest.doMock("@amazon-devices/kepler-file-system", () => ({
      KeplerFileSystem: { exists: jest.fn() },
    }));
    const second = require("./keplerCryptoPorts") as {
      findCryptoPorts: typeof findCryptoPorts;
    };
    expect(second.findCryptoPorts()).not.toBeNull();
  });

  it("is null when keplercrypto cannot be loaded, and never throws", () => {
    jest.doMock("@amazon-devices/keplercrypto", () => {
      throw new Error("no native part");
    });
    jest.doMock("@amazon-devices/kepler-file-system", () => ({
      KeplerFileSystem: {},
    }));
    const { findCryptoPorts: find } = require("./keplerCryptoPorts") as {
      findCryptoPorts: typeof findCryptoPorts;
    };
    expect(find()).toBeNull();
  });

  it("is null when the file system module is missing, or has no KeplerFileSystem", () => {
    jest.doMock("@amazon-devices/keplercrypto", () => ({
      Crypto: class {},
      SymmetricAlgorithm: {},
      KeyPurpose: {},
    }));
    jest.doMock("@amazon-devices/kepler-file-system", () => ({}));
    const { findCryptoPorts: find } = require("./keplerCryptoPorts") as {
      findCryptoPorts: typeof findCryptoPorts;
    };
    expect(find()).toBeNull();
  });

  it("gives both ports when both load", () => {
    jest.doMock("@amazon-devices/keplercrypto", () => ({
      Crypto: class {},
      SymmetricAlgorithm: { AES256: "Aes256" },
      KeyPurpose: { ENCRYPT: "E", DECRYPT: "D" },
    }));
    jest.doMock("@amazon-devices/kepler-file-system", () => ({
      KeplerFileSystem: { exists: jest.fn() },
    }));
    const { findCryptoPorts: find } = require("./keplerCryptoPorts") as {
      findCryptoPorts: typeof findCryptoPorts;
    };
    const ports = find();
    expect(ports).not.toBeNull();
    expect(typeof ports?.crypto.randomBytes).toBe("function");
    expect(typeof ports?.files.read).toBe("function");
  });
});
