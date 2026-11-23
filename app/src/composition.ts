// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { SessionRepository, StoredDeviceIdProvider } from "@stationbreak/core";
import { decodeStoredSession } from "@stationbreak/core/src/model/storedSessionCodec";
import type { RawTransport } from "@stationbreak/jellyfin";
import {
  createSessionStore,
  findCryptoPorts,
  findKeystoreNative,
  type CryptoFilePorts,
} from "./keystore";
import type { KeystoreNative } from "./keystore/nativeKeystore";
import {
  createMediaServer,
  DEBUG_BUILD,
  findNetworking,
  nativeCookieJar,
  SessionHolder,
  SessionService,
  type ClearsCookies,
} from "./session";
import { deviceIdStore } from "./session/deviceIdStore";
import { DEVICE_STORE, type KeyValueStore } from "./storage/deviceStore";

// The composition root (docs/design/secret-store.md §1): the ONE place that wires the device store, the device ID, the
// Jellyfin client, the session store, the session repository, the holder and the service. App.tsx calls it once.
// composition.test.ts checks that it uses none of the in-memory test helpers.

export interface AppServices {
  readonly holder: SessionHolder;
  /** One client for sign-in, the library calls and the stream: the token is held inside it and in the holder. */
  readonly media: ReturnType<typeof createMediaServer>;
  readonly service: SessionService;
}

/** What tests may replace: the device store, the native module (null: absent), the transport and the build type. */
export interface AppServiceOverrides {
  readonly kv?: KeyValueStore;
  readonly native?: KeystoreNative | null;
  /** The crypto-file backend's ports; null: absent; undefined: the real ones (docs/design/secret-store.md §4b). */
  readonly cryptoFile?: CryptoFilePorts | null;
  readonly transport?: RawTransport;
  readonly debugBuild?: boolean;
  /** React Native's `Networking` (its cookie jar is emptied on sign-out); null: absent; undefined: the real one. */
  readonly networking?: ClearsCookies | null;
}

export function createAppServices(
  overrides: AppServiceOverrides = {},
): AppServices {
  const kv = overrides.kv ?? DEVICE_STORE;
  const native =
    overrides.native === undefined ? findKeystoreNative() : overrides.native;
  const media = createMediaServer(
    overrides.transport,
    new StoredDeviceIdProvider(deviceIdStore(kv)),
    overrides.debugBuild ?? DEBUG_BUILD,
  );
  const holder = new SessionHolder();
  const repository = new SessionRepository(
    createSessionStore(
      native,
      kv,
      undefined,
      overrides.cryptoFile === undefined
        ? findCryptoPorts()
        : overrides.cryptoFile,
      // A crypto-file session found beside another one is revoked before it is deleted (design §4b): the same two calls
      // as `SessionService.revokeStored`. Best effort; the stored text and the token are never logged.
      async (value) => {
        const stored = decodeStoredSession(value);
        if (stored === null) return;
        const resumed = await media.resume(stored);
        if (resumed.kind === "ok") await media.revoke(resumed.value);
      },
    ),
    media,
  );
  return {
    holder,
    media,
    service: new SessionService(media, holder, repository, {
      cookieJar: nativeCookieJar(
        overrides.networking === undefined
          ? findNetworking()
          : (overrides.networking ?? undefined),
      ),
    }),
  };
}
