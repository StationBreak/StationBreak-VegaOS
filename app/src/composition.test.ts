// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

declare const __dirname: string;
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");
const path = jest.requireActual<{ join(...parts: string[]): string }>("path");

jest.mock("@amazon-devices/keplerscript-turbomodule-api", () => ({
  TurboModuleRegistry: { get: () => null },
}));

import { kindOf } from "./session/testing";
import { SERVER_SETTING_KEY } from "./session/serverSetting";
import { createAppServices } from "./composition";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_USER,
} from "./data/testing/fakeJellyfin";
import { DEVICE_ID_STORAGE_KEY } from "./session/deviceIdStore";
import type { KeyValueStore } from "./storage/deviceStore";

describe("the composition root", () => {
  it("hands over the library selection setting over the device store", async () => {
    const values = new Map<string, string>();
    const { selection } = createAppServices({
      kv: {
        getItem: async (k: string) => values.get(k) ?? null,
        setItem: async (k: string, v: string) => {
          values.set(k, v);
        },
        removeItem: async (k: string) => {
          values.delete(k);
        },
      },
      native: null,
      cryptoFile: null,
    });
    const server = "5".repeat(32);
    const user = "7".repeat(32);
    expect(await selection.load(server, user)).toEqual({ kind: "none" });
    expect(await selection.save(server, user, new Set(["a".repeat(32)]))).toBe(
      true,
    );
    expect([...values.keys()]).toEqual(["stationbreak.libraries.v1"]);
  });

  it("uses none of the in-memory test helpers", () => {
    const text = fs.readFileSync(
      path.join(__dirname, "composition.ts"),
      "utf8",
    );
    for (const name of [
      "InMemorySecretStore",
      "InMemoryDeviceIdStore",
      "memoryDeviceIds",
      "inMemoryRepo",
      "testing",
    ]) {
      expect({ name, used: text.includes(name) }).toEqual({
        name,
        used: false,
      });
    }
  });

  it("keeps the device ID in the device store; with no keystore module, nothing else", async () => {
    const values = new Map<string, string>();
    const kv: KeyValueStore = {
      getItem: async (k) => values.get(k) ?? null,
      setItem: async (k, v) => {
        values.set(k, v);
      },
      removeItem: async (k) => {
        values.delete(k);
      },
    };
    const error = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const { service } = createAppServices({
        kv,
        transport: new FakeJellyfin(),
      });
      // No module linked (PR A): the restore finds nothing.
      expect(kindOf(await service.restore())).toBe("signedOut");
      const outcome = await service.signIn({
        address: "https://media.example",
        username: SYNTHETIC_USER,
        password: SYNTHETIC_PASSWORD,
      });
      expect(outcome.ok).toBe(true);
      for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
      // The session is not stored with no keystore; the server's address (no secret) is, for the sign-in field.
      expect([...values.keys()].sort()).toEqual(
        [DEVICE_ID_STORAGE_KEY, SERVER_SETTING_KEY].sort(),
      );
      expect(values.get(SERVER_SETTING_KEY)).not.toContain(SYNTHETIC_PASSWORD);
      expect(values.get(DEVICE_ID_STORAGE_KEY)).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    } finally {
      error.mockRestore();
    }
  });

  it("with no Networking on the platform, signing out still finishes (#52)", async () => {
    const { service } = createAppServices({
      kv: {
        getItem: async () => null,
        setItem: async () => undefined,
        removeItem: async () => undefined,
      },
      native: null,
      networking: null,
    });
    await expect(service.signOut()).resolves.toBe("complete");
  });

  it("signing out clears the platform's cookie jar (#52)", async () => {
    const clearCookies = jest.fn((done: (cleared: boolean) => void) =>
      done(true),
    );
    const { service } = createAppServices({
      kv: {
        getItem: async () => null,
        setItem: async () => undefined,
        removeItem: async () => undefined,
      },
      native: null,
      networking: { clearCookies },
    });
    await service.signOut();
    expect(clearCookies).toHaveBeenCalledTimes(1);
  });
});
