// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  decodeStoredAddress,
  encodeStoredAddress,
  type ServerAddress,
} from "@stationbreak/core";
import type { KeyValueStore } from "./deviceStore";

// The server the viewer last signed in to, kept so a launch (and a sign-out, and a refused session) opens sign-in with the
// address filled in, as the Fire app does with its stored server settings (`ServerSettings`). It holds NO secret: a scheme,
// a host, a port and a subpath, written after the server ACCEPTED the credentials (so only an address a probe landed on; a
// sign-in that is then superseded, or whose session cannot be held, may still have written it), kept through
// a sign-out and a refusal, and replaced by the next sign-in. It is never logged. It is NOT trusted: it only fills a text
// field, and whatever is typed goes through the same probe, cleartext gate and origin check as any typed address. Anything
// that does not read back as an address is no address (fail closed to the empty field). The decode is strict and rejects extra
// keys, so a downgrade to a build that wrote a different shape drops the saved address: acceptable for a convenience field.

/** The key the server address is kept under: plain, no secret. The literal is pinned in `noStorage.test.ts` and `noCustomChannels.test.ts`. */
export const SERVER_SETTING_KEY = "stationbreak.server.v1";
const VERSION = 1;

export class ServerSetting {
  constructor(private readonly kv: KeyValueStore) {}

  /** The stored address, or null when there is none or what is stored is not an address this version wrote. Never throws. */
  async load(): Promise<ServerAddress | null> {
    try {
      const text = await this.kv.getItem(SERVER_SETTING_KEY);
      if (text === null) return null;
      const value: unknown = JSON.parse(text);
      if (typeof value !== "object" || value === null) return null;
      const record = value as Readonly<Record<string, unknown>>;
      const keys = Object.keys(record).sort().join(",");
      if (keys !== "address,v" || record.v !== VERSION) return null;
      // The core's own check: scheme, a usable host, a port in range, a subpath; it throws for anything else.
      return decodeStoredAddress(record.address);
    } catch {
      return null;
    }
  }

  /** Stores `address`. Best effort: a store that fails leaves the field empty next time, nothing more. Never throws. */
  async save(address: ServerAddress): Promise<void> {
    try {
      await this.kv.setItem(
        SERVER_SETTING_KEY,
        JSON.stringify({ v: VERSION, address: encodeStoredAddress(address) }),
      );
    } catch {
      // Nothing to do: the address is a convenience.
    }
  }
}
