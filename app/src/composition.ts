// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { SessionRepository, StoredDeviceIdProvider } from "@stationbreak/core";
import { decodeStoredSession } from "@stationbreak/core";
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
  findNetworking,
  nativeCookieJar,
  SessionHolder,
  SessionService,
  type ClearsCookies,
} from "./session";
import { deviceIdStore } from "./session/deviceIdStore";
import { LibrarySelectionSetting } from "./libraries/librarySelection";
import { GuideThemeSetting } from "./layout/guideTheme";
import { ChannelChangeSetting } from "./layout/channelChange";
import { ScreenFitSetting } from "./layout/screenFit";
import { ServerSetting } from "./storage/serverSetting";
import { deviceLibraryCache, deviceLogos } from "./lineup/deviceLineups";
import { tellingNoStoredSession } from "./session/noStoredSession";
import { revokeStoredSession } from "./session/revokeStored";
import { LastChannelStore } from "./live/lastChannel";
import { DEVICE_STORE, type KeyValueStore } from "./storage/deviceStore";

// The composition root (docs/design/secret-store.md §1): the ONE place that wires the device store, the device ID, the
// Jellyfin client, the session store, the session repository, the holder and the service. App.tsx calls it once.
// composition.test.ts checks that it uses none of the in-memory test helpers.

export interface AppServices {
  readonly holder: SessionHolder;
  /** One client for sign-in, the library calls and the stream: the token is held inside it and in the holder. */
  readonly media: ReturnType<typeof createMediaServer>;
  readonly service: SessionService;
  /** The libraries the viewer chose, kept per server and user (plain storage, no secret). */
  readonly selection: LibrarySelectionSetting;
  /** The viewer's screen fit (plain storage, no secret). */
  readonly screenFit: ScreenFitSetting;
  /** The viewer's appearance, Dark or Light (plain storage, no secret). */
  readonly guideTheme: GuideThemeSetting;
  /** What live TV shows while the channel changes (plain storage, no secret). */
  readonly channelChange: ChannelChangeSetting;
  /** The last channel watched, kept per server and user (plain storage: a channel id and number). */
  readonly lastChannels: LastChannelStore;
}

/** What tests may replace: the device store, the native module (null: absent), the transport and the build type. */
export interface AppServiceOverrides {
  readonly kv?: KeyValueStore;
  readonly native?: KeystoreNative | null;
  /** The crypto-file backend's ports; null: absent; undefined: the real ones (docs/design/secret-store.md §4b). */
  readonly cryptoFile?: CryptoFilePorts | null;
  readonly transport?: RawTransport;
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
  );
  const holder = new SessionHolder();
  const sessionStore = createSessionStore(native, kv, {
    // Looked for when the first decision needs them, not at startup (keystore/index.ts).
    cryptoFile:
      overrides.cryptoFile === undefined
        ? findCryptoPorts
        : () => overrides.cryptoFile ?? null,
    // A crypto-file session found beside another one is revoked, then deleted (design §4b): the same two calls as
    // `SessionService.revokeStored`. Best effort; the stored text and the token are never logged.
    onOrphan: async (value) => {
      const stored = decodeStoredSession(value);
      if (stored !== null) await revokeStoredSession(media, stored);
    },
  });
  const repository = new SessionRepository(
    // No stored session, confirmed: no logo is kept for anyone.
    tellingNoStoredSession(sessionStore, () => {
      deviceLogos()
        ?.clear()
        .catch(() => undefined);
    }),
    media,
  );
  return {
    holder,
    media,
    selection: new LibrarySelectionSetting(kv),
    screenFit: new ScreenFitSetting(kv),
    guideTheme: new GuideThemeSetting(kv),
    channelChange: new ChannelChangeSetting(kv),
    lastChannels: new LastChannelStore(kv),
    service: new SessionService(media, holder, repository, {
      serverSetting: new ServerSetting(kv),
      libraryCache: deviceLibraryCache() ?? undefined,
      cookieJar: nativeCookieJar(
        overrides.networking === undefined
          ? findNetworking()
          : (overrides.networking ?? undefined),
      ),
    }),
  };
}
