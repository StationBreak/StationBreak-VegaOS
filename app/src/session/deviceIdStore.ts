// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  SECRET_STORE_FAILURE,
  secretStoreSuccess,
  type DeviceIdStore,
} from "@stationbreak/core";
import type { KeyValueStore } from "../storage/deviceStore";

// The device ID, kept in the device's plain key-value store (docs/design/secret-store.md §1). It is not a secret: it
// names this device to the server (ADR-0006), so a reinstall or a new sign-in replaces the token an earlier failed
// logout left behind. It never goes into the session store, and this store offers nothing but the ID's two calls.

export const DEVICE_ID_STORAGE_KEY = "stationbreak.device_id";

export function deviceIdStore(kv: KeyValueStore): DeviceIdStore {
  return {
    async loadDeviceId() {
      try {
        return secretStoreSuccess(await kv.getItem(DEVICE_ID_STORAGE_KEY));
      } catch {
        return SECRET_STORE_FAILURE;
      }
    },
    async saveDeviceId(id: string) {
      try {
        await kv.setItem(DEVICE_ID_STORAGE_KEY, id);
        return secretStoreSuccess(undefined);
      } catch {
        return SECRET_STORE_FAILURE;
      }
    },
  };
}
