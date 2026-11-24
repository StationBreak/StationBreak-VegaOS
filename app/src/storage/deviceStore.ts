// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { TurboModuleRegistry } from "@amazon-devices/keplerscript-turbomodule-api";
import { findFilePort } from "../keystore/keplerCryptoPorts";
import { trace } from "../debugTrace";
import { fileKeyValueStore } from "./fileKeyValueStore";

// The device's plain, unencrypted key-value store (Vega's system-deployed AsyncStorage), shared by everything the app
// keeps between launches: the viewer's channel choices (channels/choicesStore.ts), track choices
// (tracks/deviceTrackChoiceStore.ts), the device ID (session/deviceIdStore.ts) and the session store's ciphertext
// (keystore/). This is the ONLY file that names AsyncStorage (noStorage.test.ts enforces that). Nothing here is
// encrypted: a secret never reaches it except sealed (issue #60).

/** The slice of a key-value store the app uses. AsyncStorage is one; tests pass a fake. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

// The device's AsyncStorage, loaded on first use rather than imported, and only once the device is known to have its
// native module. The package's JS throws as soon as it is loaded on a device whose OS lacks the native library (seen on
// a stick, OS 2.0 TV Ship/536): imported, that stopped the app before its first screen (#120); loaded and caught, the
// module loader still reported it as an uncaught error, which a debug build shows over everything. So the native module
// is looked up first, by the names the package itself tries (src/RCTAsyncStorage.ts), and the package is loaded only
// when one is there. Without it every call fails, which each user of this store already treats as nothing stored and
// "could not be saved" (#121).
const NATIVE_NAMES = [
  "RNCAsyncStorage",
  "PlatformLocalStorage",
  "RNC_AsyncSQLiteDBStorage",
] as const;

let loaded: KeyValueStore | null | undefined;

function hasNativeStore(): boolean {
  try {
    return NATIVE_NAMES.some((name) => TurboModuleRegistry.get(name) != null);
  } catch {
    return false;
  }
}

function deviceStore(): KeyValueStore | null {
  if (loaded !== undefined) return loaded;
  loaded = null;
  if (!hasNativeStore()) {
    // No AsyncStorage library (the stick): keep the same plain values in files, as the session store already does, so a
    // choice (the libraries, the channels, the tracks, the device ID) survives a relaunch there.
    const files = findFilePort();
    loaded = files === null ? null : fileKeyValueStore(files);
    trace("kv", loaded === null ? "none" : "file");
    return loaded;
  }
  try {
    const mod = require("@react-native-async-storage/async-storage") as
      { default?: KeyValueStore } | undefined;
    loaded = mod?.default ?? null;
  } catch {
    loaded = null;
  }
  trace("kv", loaded === null ? "none" : "native");
  return loaded;
}

/** The device's store (AsyncStorage, else files), or a store whose every call fails when the device has neither. */
export const DEVICE_STORE: KeyValueStore = {
  getItem: (key) => withStore((store) => store.getItem(key)),
  setItem: (key, value) => withStore((store) => store.setItem(key, value)),
  removeItem: (key) => withStore((store) => store.removeItem(key)),
};

/**
 * Whether the device has a store at all (its native library is there). False means every call below fails. It is decided
 * once, at the first use, and kept: an error thrown by the module registry then would read as "missing" for the whole run
 * (the store is simply unused; nothing is corrupted).
 */
export function hasDeviceStore(): boolean {
  return deviceStore() !== null;
}

async function withStore<T>(
  call: (store: KeyValueStore) => Promise<T>,
): Promise<T> {
  const store = deviceStore();
  if (store === null) throw new Error("No storage on this device");
  return call(store);
}
