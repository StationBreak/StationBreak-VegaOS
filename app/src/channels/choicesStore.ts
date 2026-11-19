// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { TurboModuleRegistry } from "@amazon-devices/keplerscript-turbomodule-api";
import {
  decodeChoices,
  encodeChoices,
  type ViewerChoices,
} from "./viewerChoices";

// Where the viewer's channel choices (viewerChoices.ts) are kept on the device: the platform's unencrypted key-value
// store (Vega's system-deployed AsyncStorage), one entry per server and signed-in user. Owner decision 2026-11-16: the
// choices are not secret (which channels are on, their numbers, and the adult channel's consent), so plain app storage
// is fine; where the session token lives is a separate decision (#60), and nothing here touches the session.
//
// Every failure is quiet and safe: a read that fails, or finds text that does not decode, is no choices (the planner's
// own lineup); a write or a removal that fails says so, and the Channels screen shows that it could not be saved
// (ChannelsRoute.tsx: the change still applies to the lineup on screen).

/** The slice of a key-value store this file uses. AsyncStorage is one; tests pass a fake. */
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
// when one is there. Without it every call fails, which the methods below already treat as no stored choices and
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
  if (!hasNativeStore()) return loaded;
  try {
    const mod = require("@react-native-async-storage/async-storage") as
      { default?: KeyValueStore } | undefined;
    loaded = mod?.default ?? null;
  } catch {
    loaded = null;
  }
  return loaded;
}

/** The device's store, or a store whose every call fails when the device has none. */
export const DEVICE_STORE: KeyValueStore = {
  getItem: (key) => withStore((store) => store.getItem(key)),
  setItem: (key, value) => withStore((store) => store.setItem(key, value)),
  removeItem: (key) => withStore((store) => store.removeItem(key)),
};

async function withStore<T>(
  call: (store: KeyValueStore) => Promise<T>,
): Promise<T> {
  const store = deviceStore();
  if (store === null) throw new Error("No storage on this device");
  return call(store);
}

const KEY_PREFIX = "stationbreak.channels.v1.";

// A server or user ID as the planner uses it: 32 lower-case hex digits. Anything else gets no key, so no entry.
const PLANNER_ID = /^[0-9a-f]{32}$/;

/** The store key `prefix` + `server` + `user`, or null when either is not a planner ID. One rule for every per-account record. */
export function plannerKey(
  prefix: string,
  server: string,
  user: string,
): string | null {
  if (!PLANNER_ID.test(server) || !PLANNER_ID.test(user)) return null;
  return `${prefix}${server}.${user}`;
}

/** The store key for `server` and `user`, or null when either is not a planner ID. */
export function choicesKey(server: string, user: string): string | null {
  return plannerKey(KEY_PREFIX, server, user);
}

/** The viewer's choices for one server and user, read, written and forgotten through a key-value store. */
export class ChoicesStore {
  constructor(private readonly store: KeyValueStore = DEVICE_STORE) {}

  /** The stored choices, or none when there are none, the read fails or the text does not decode. Never throws. */
  async read(server: string, user: string): Promise<ViewerChoices> {
    const key = choicesKey(server, user);
    if (key === null) return [];
    try {
      return decodeChoices(await this.store.getItem(key));
    } catch {
      return [];
    }
  }

  /** Stores `choices`; false when they cannot be encoded or the write fails. Never throws. */
  async write(
    server: string,
    user: string,
    choices: ViewerChoices,
  ): Promise<boolean> {
    const key = choicesKey(server, user);
    if (key === null) return false;
    let text: string;
    try {
      text = encodeChoices(choices);
    } catch {
      return false;
    }
    try {
      await this.store.setItem(key, text);
      return true;
    } catch {
      return false;
    }
  }

  /** Forgets the choices (Reset channels); false when the removal fails. Never throws. */
  async forget(server: string, user: string): Promise<boolean> {
    const key = choicesKey(server, user);
    if (key === null) return false;
    try {
      await this.store.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }
}
