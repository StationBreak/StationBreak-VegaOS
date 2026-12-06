// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { normaliseId, type Library } from "@stationbreak/core";
import { MAX_CHOSEN_LIBRARIES } from "../limits";
import type { KeyValueStore } from "../storage/deviceStore";

// The libraries the viewer chose, kept so the lineup is built from them (the Fire app keeps the same choice beside its server
// record: `ServerSettings.loadLibraries`). It holds no secret: a server id, a user id and library ids, kept in the plain key-value
// store, never logged. A selection belongs to ONE server and ONE user: it is read back only for the same pair, and is
// otherwise no selection (which shows the picker). Anything that does not read back exactly as written is no selection (fail
// closed). A stored selection can only NARROW what loads: it is intersected with what the server lists now.

/** The key the selection is kept under (plain, no secret; pinned in `noStorage.test.ts` and `noCustomChannels.test.ts`). */
export const LIBRARY_SELECTION_KEY = "stationbreak.libraries.v1";
const VERSION = 1;
const MAX_IDS = MAX_CHOSEN_LIBRARIES;
const CANONICAL = /^[0-9a-f]{32}$/;

/** What a lineup is built from: every library the server lists (demo and tests, on purpose), or exactly the chosen ones. */
export type LibrarySelection =
  | { readonly kind: "all" }
  | { readonly kind: "chosen"; readonly ids: ReadonlySet<string> };

/** Every library: the explicit spelling of "no selection" for callers that mean it. */
export const ALL_LIBRARIES: LibrarySelection = { kind: "all" };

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

/** What `load` says when the store itself failed (as opposed to nothing, or something else, being stored). */
export const UNREADABLE = "unreadable";

/** The same libraries, whatever the order. */
export const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((id) => b.has(id));

export class LibrarySelectionSetting {
  constructor(private readonly kv: KeyValueStore) {}

  /**
   * The ids chosen by `user` on `server`; null when nothing is stored, it is another server's or user's, or what is stored does
   * not read back as exactly what this version wrote (fail closed: the picker); [UNREADABLE] when the store itself FAILED, so
   * the caller does not offer wide defaults that would overwrite a narrower choice it could not read. Never throws. The server
   * and user ids are normalised as the planner does (braces, hyphens, case): a stored selection is for the normalised pair.
   * An empty selection is never stored, so a stored one is never empty.
   */
  async load(
    server: string,
    user: string,
  ): Promise<ReadonlySet<string> | null | typeof UNREADABLE> {
    const s = normaliseId(server);
    const u = normaliseId(user);
    if (s === null || u === null) return null;
    let text: string | null;
    try {
      text = await this.kv.getItem(LIBRARY_SELECTION_KEY);
    } catch {
      return UNREADABLE;
    }
    try {
      if (text === null) return null;
      const value: unknown = JSON.parse(text);
      if (typeof value !== "object" || value === null) return null;
      const record = value as Readonly<Record<string, unknown>>;
      if (
        Object.keys(record).sort().join(",") !== "ids,server,user,v" ||
        record.v !== VERSION ||
        record.server !== s ||
        record.user !== u ||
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
    const s = normaliseId(server);
    const u = normaliseId(user);
    if (s === null || u === null) return false;
    if (ids.size === 0 || ids.size > MAX_IDS) return false;
    for (const id of ids) if (!CANONICAL.test(id)) return false;
    try {
      await this.kv.setItem(
        LIBRARY_SELECTION_KEY,
        JSON.stringify({
          v: VERSION,
          server: s,
          user: u,
          ids: [...ids].sort(),
        }),
      );
      return true;
    } catch {
      return false;
    }
  }

  /** Forgets the stored choice, whoever's it is (Fire's `LibrarySetup.clear`, on Switch user). False when the store failed. */
  async clear(): Promise<boolean> {
    try {
      await this.kv.removeItem(LIBRARY_SELECTION_KEY);
      return true;
    } catch {
      return false;
    }
  }
}
