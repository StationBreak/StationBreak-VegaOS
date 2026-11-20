// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KeyValueStore } from "../storage/deviceStore";
import { DEVICE_ID_STORAGE_KEY, deviceIdStore } from "./deviceIdStore";

function kv(): KeyValueStore & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: async (k) => values.get(k) ?? null,
    setItem: async (k, v) => {
      values.set(k, v);
    },
    removeItem: async (k) => {
      values.delete(k);
    },
  };
}

describe("deviceIdStore", () => {
  it("keeps the one ID under its own key, in plain device storage", async () => {
    const store = kv();
    const ids = deviceIdStore(store);
    expect(await ids.loadDeviceId()).toEqual({ kind: "success", value: null });
    expect(await ids.saveDeviceId("synthetic-device")).toEqual({
      kind: "success",
      value: undefined,
    });
    expect([...store.values]).toEqual([
      [DEVICE_ID_STORAGE_KEY, "synthetic-device"],
    ]);
    expect(await ids.loadDeviceId()).toEqual({
      kind: "success",
      value: "synthetic-device",
    });
  });

  it("offers only the device ID calls, never a key-based secret store", () => {
    const ids = deviceIdStore(kv()) as unknown as Record<string, unknown>;
    expect(Object.keys(ids).sort()).toEqual(["loadDeviceId", "saveDeviceId"]);
  });

  it("a storage fault is a failure, never a throw", async () => {
    const failing: KeyValueStore = {
      getItem: () => Promise.reject(new Error("synthetic")),
      setItem: () => Promise.reject(new Error("synthetic")),
      removeItem: () => Promise.reject(new Error("synthetic")),
    };
    const ids = deviceIdStore(failing);
    expect(await ids.loadDeviceId()).toEqual({ kind: "failure" });
    expect(await ids.saveDeviceId("synthetic-device")).toEqual({
      kind: "failure",
    });
  });
});
