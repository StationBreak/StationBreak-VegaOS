// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Phil's decision on token storage (#262, docs/design/secret-store.md "Token only ..."): only the Jellyfin access token is stored, never the
// password; it is sealed with AES-256-GCM under a FRESH 12-byte IV for every write; the sealed record lives in the app-private /data folder
// with its key beside it. This pins it through the whole app wiring with the crypto-file backend (the stick's real state: the private keystore
// is not supported there), synthetic data only.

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
import {
  aad,
  base64FromBytes,
  bytesFromBase64,
  decodeBlob,
  IV_LENGTH,
} from "./blobCodec";
import { FakeCrypto, FakeFiles } from "./cryptoFileTesting";
import { KEYSTORE_CONTRACT_VERSION } from "./keystoreContract";
import { FakeNative, b64, unb64, utf8Bytes, utf8Text } from "./testing";

const KEY = SessionRepository.SESSION_KEY;
const input = {
  address: "https://media.example",
  username: SYNTHETIC_USER,
  password: SYNTHETIC_PASSWORD,
};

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

/** The password in any form a store might hold it: plain, base64 of its UTF-8, or base64 text that decodes to it. */
const holdsPassword = (value: string): boolean =>
  value.includes(SYNTHETIC_PASSWORD) ||
  value.includes(b64(utf8Bytes(SYNTHETIC_PASSWORD))) ||
  (/^[A-Za-z0-9+/=]+$/.test(value) &&
    utf8Text(unb64(value)).includes(SYNTHETIC_PASSWORD));

const unavailable = (): FakeNative => {
  const native = new FakeNative();
  native.availability = {
    contract: KEYSTORE_CONTRACT_VERSION,
    status: "unavailable",
    level: "none",
  };
  return native;
};

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

/** What the store holds right now: each slot's record (the key, the IV and the sealed bytes) and its path. */
function recordsOf(files: FakeFiles) {
  return [...files.files.entries()].map(([path, text]) => {
    const record = JSON.parse(text) as { k: string; b: string };
    const blob = decodeBlob(unb64(record.b));
    if (blob === null) throw new Error("not a blob");
    return { path, key: unb64(record.k), iv: blob.iv, sealed: blob.ciphertext };
  });
}

describe("token only, AES-GCM, a fresh IV per write, /data with the key beside the blob", () => {
  const rig = () => {
    const files = new FakeFiles();
    const crypto = new FakeCrypto();
    const kv = new SpyKv();
    const printed: string[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        printed.push(args.map(String).join(" "));
      }),
    );
    const services = createAppServices({
      kv,
      native: unavailable(),
      cryptoFile: { crypto, files },
      transport: new FakeJellyfin(),
    });
    return {
      files,
      crypto,
      kv,
      printed,
      services,
      done: () => spies.forEach((s) => s.mockRestore()),
    };
  };

  it("a sign-in puts the password in no file, no write of the device store and no line the app prints", async () => {
    const { files, kv, printed, services, done } = rig();
    try {
      expect(await services.service.signIn(input)).toEqual({ ok: true });
      await settle();
      expect(files.files.size).toBe(1);
      for (const [path, text] of files.files) {
        expect({ path, holds: holdsPassword(text) }).toEqual({
          path,
          holds: false,
        });
        expect(holdsPassword(path)).toBe(false);
      }
      for (const [key, value] of kv.writes) {
        expect({ key, holds: holdsPassword(value) }).toEqual({
          key,
          holds: false,
        });
      }
      expect(printed.some((line) => holdsPassword(line))).toBe(false);
    } finally {
      done();
    }
  });

  it("the sealed record opens to the token and its session fields only (no password field), under /data", async () => {
    const { files, crypto, services, done } = rig();
    try {
      await services.service.signIn(input);
      await settle();
      const [record] = recordsOf(files);
      expect(record.path.startsWith("/data/")).toBe(true);
      // The key is in the same record, beside the blob: opening needs nothing else.
      const plain = utf8Text(
        await crypto.decrypt(record.key, record.iv, aad(KEY), record.sealed),
      );
      expect(holdsPassword(plain)).toBe(false);
      const stored = JSON.parse(plain) as Record<string, unknown>;
      expect(Object.keys(stored).sort()).toEqual([
        "address",
        "serverId",
        "token",
        "userId",
        "version",
      ]);
      expect(stored.token).toBe(SYNTHETIC_TOKEN);
    } finally {
      done();
    }
  });

  it("every write has a 12-byte IV of its own and a key of its own: three sign-ins, three IVs and keys", async () => {
    const { files, crypto, services, done } = rig();
    try {
      const ivs = new Set<string>();
      const keys = new Set<string>();
      for (let i = 0; i < 3; i++) {
        expect(await services.service.signIn(input)).toEqual({ ok: true });
        await settle();
        const records = recordsOf(files);
        expect(records).toHaveLength(1);
        expect(records[0].iv).toHaveLength(IV_LENGTH);
        expect(records[0].key).toHaveLength(32);
        ivs.add(base64FromBytes(records[0].iv));
        keys.add(base64FromBytes(records[0].key));
        await services.service.signOut();
        await settle();
      }
      expect(ivs.size).toBe(3);
      expect(keys.size).toBe(3);
      // The IVs the random source handed out are exactly those sealed with (none reused, none invented).
      expect(new Set(crypto.nonces).size).toBe(crypto.nonces.length);
      expect(
        crypto.nonces.every((n) => bytesFromBase64(n)?.length === 12),
      ).toBe(true);
    } finally {
      done();
    }
  });
});
