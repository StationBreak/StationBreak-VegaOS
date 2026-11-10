// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { isSecretStoreSuccess, type SecretStore } from "./secretStore";

/** Where the adapter gets the Jellyfin device ID (R13). A port, so Phase 5's per-profile policy changes this. */
export interface DeviceIdProvider {
  deviceId(): Promise<string>;
}

/** One random UUID v4, with no hardware identifier and no Node-only API. */
/** A device ID goes into the `Authorization` header and into Jellyfin's per-device token records: plain characters only. */
function isValidDeviceId(text: string): boolean {
  return /^[A-Za-z0-9._-]{1,64}$/.test(text);
}

function randomUuid(): string {
  const bytes = new Uint8Array(16);
  const secure = (
    globalThis as {
      crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array };
    }
  ).crypto;
  if (secure !== undefined && typeof secure.getRandomValues === "function") {
    secure.getRandomValues(bytes);
  } else {
    // No cryptographic source on this runtime: not a credential, but it names this device to the server.
    for (let index = 0; index < bytes.length; index++) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex: string[] = [];
  for (let index = 0; index < bytes.length; index++) {
    hex.push(bytes[index].toString(16).padStart(2, "0"));
  }
  const text = hex.join("");
  return (
    `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-` +
    `${text.slice(16, 20)}-${text.slice(20)}`
  );
}

/**
 * One random UUID per install, kept under its own key in the [SecretStore] and never cleared by sign-out, so signing
 * in again replaces the token an earlier failed logout left behind (Jellyfin revokes the earlier token for the same
 * user and device, ADR-0006). Not derived from `ANDROID_ID` or any hardware identifier.
 *
 * If the store can't be read, a new ID lives in memory for this run only and the stored one is never overwritten. If it
 * can't be written, the same.
 *
 * One lock covers the cache, the load and the save, so two callers asking at once on the first launch get the same ID
 * and it is saved once.
 */
export class StoredDeviceIdProvider implements DeviceIdProvider {
  private readonly store: SecretStore;

  private readonly newId: () => string;

  private lock: Promise<unknown>;

  private cached: string | null;

  constructor(store: SecretStore, newId: () => string = randomUuid) {
    this.store = store;
    this.newId = newId;
    this.lock = Promise.resolve();
    this.cached = null;
  }

  deviceId(): Promise<string> {
    return this.runExclusive(async () => {
      if (this.cached !== null) return this.cached;

      const loaded = await this.store.load(StoredDeviceIdProvider.KEY);
      let id: string;
      if (isSecretStoreSuccess(loaded)) {
        if (loaded.value !== null && isValidDeviceId(loaded.value)) {
          id = loaded.value;
        } else {
          id = this.freshId();
          await this.store.save(StoredDeviceIdProvider.KEY, id);
        }
      } else {
        id = this.freshId();
      }
      this.cached = id;
      return id;
    });
  }

  /** A new ID, checked: a generator that hands back something unsafe for a header is a bug, not a device ID. */
  private freshId(): string {
    const id = this.newId();
    if (!isValidDeviceId(id))
      throw new Error("The device ID generator gave an unusable ID");
    return id;
  }

  private runExclusive<T>(action: () => Promise<T>): Promise<T> {
    const run = this.lock.then(action, action);
    this.lock = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  static readonly KEY = "device_id";
}
