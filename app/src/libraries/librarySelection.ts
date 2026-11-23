// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { Library } from "@stationbreak/core";
import type { KeyValueStore } from "../storage/deviceStore";

// The libraries the viewer chose, kept so the lineup is built from them (the Fire app keeps the same choice beside its server
// record: `ServerSettings.loadLibraries`). It holds no secret: a server id, a user id and library ids, kept in the plain key-value
// store, never logged. A selection belongs to ONE server and ONE user: it is read back only for the same pair, and is
// otherwise no selection (which shows the picker). Anything that does not read back exactly as written is no selection (fail
// closed). A stored selection can only NARROW what loads: it is intersected with what the server lists now.

/** The key the selection is kept under (plain, no secret; pinned in `noStorage.test.ts` and `noCustomChannels.test.ts`). */
export const LIBRARY_SELECTION_KEY = "stationbreak.libraries.v1";
const VERSION = 1;
/** More libraries than any server has: a stored list longer than this is not one this version wrote. */
const MAX_IDS = 200;
const CANONICAL = /^[0-9a-f]{32}$/;

/** What the picker starts with (the Fire app's `LibraryDefaults.ticked`): every library except home videos. */
export function defaultSelection(
  libraries: readonly Library[],
): ReadonlySet<string> {
  return new Set(
    libraries.filter((l) => l.kind !== "HomeVideos").map((l) => l.id as string),
  );
}

/** What `libraries` that are in `selection` and still listed: a stored id the server no longer has is ignored. */
export function chosenLibraries(
  libraries: readonly Library[],
  selection: ReadonlySet<string>,
): readonly Library[] {
  return libraries.filter((l) => selection.has(l.id));
}

export class LibrarySelectionSetting {
  constructor(private readonly kv: KeyValueStore) {}

  /**
   * The ids chosen by `user` on `server`, or null: nothing stored, another server's or user's, or not readable. Never throws.
   * An empty selection is never stored, so a stored one is never empty.
   */
  async load(
    server: string,
    user: string,
  ): Promise<ReadonlySet<string> | null> {
    if (!CANONICAL.test(server) || !CANONICAL.test(user)) return null;
    try {
      const text = await this.kv.getItem(LIBRARY_SELECTION_KEY);
      if (text === null) return null;
      const value: unknown = JSON.parse(text);
      if (typeof value !== "object" || value === null) return null;
      const record = value as Readonly<Record<string, unknown>>;
      if (
        Object.keys(record).sort().join(",") !== "ids,server,user,v" ||
        record.v !== VERSION ||
        record.server !== server ||
        record.user !== user ||
        !Array.isArray(record.ids)
      ) {
        return null;
      }
      const ids: readonly unknown[] = record.ids;
      if (ids.length === 0 || ids.length > MAX_IDS) return null;
      const out = new Set<string>();
      for (const id of ids) {
        if (typeof id !== "string" || !CANONICAL.test(id)) return null;
        out.add(id);
      }
      return out;
    } catch {
      return null;
    }
  }

  /** Stores the choice for this server and user (replacing any other). False for an empty choice or a failed write. */
  async save(
    server: string,
    user: string,
    ids: ReadonlySet<string>,
  ): Promise<boolean> {
    if (!CANONICAL.test(server) || !CANONICAL.test(user)) return false;
    if (ids.size === 0 || ids.size > MAX_IDS) return false;
    for (const id of ids) if (!CANONICAL.test(id)) return false;
    try {
      await this.kv.setItem(
        LIBRARY_SELECTION_KEY,
        JSON.stringify({ v: VERSION, server, user, ids: [...ids].sort() }),
      );
      return true;
    } catch {
      return false;
    }
  }
}
