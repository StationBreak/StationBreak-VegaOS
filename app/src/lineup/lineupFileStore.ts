// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KeyValuePort } from "@stationbreak/core";
import { LineupLimits } from "@stationbreak/core";
import { LINEUP_FILE_VERSION as VERSION } from "@stationbreak/core";
import { plannerKey } from "../storage/plannerKey";

// The stored lineup's text, one value per server and user: the Fire app's `FileLineupStore` / `LineupFiles` (data:settings), over
// the two-slot file store the Kids Mode lock uses (kids/slottedFileStore.ts). It keeps opaque text and knows nothing of the
// format (lineupKeeper.ts reads it). Fire writes a staged `.new` file, syncs and renames it; this platform's file API has no
// rename and no sync (platform/filePort.ts: exists, read, write, remove), so the two slots stand in for the rename: a write goes
// to the slot that does not hold the newest value, a torn slot does not parse, and the other one is read. An APP crash costs the
// last change and never the file; a POWER CUT can roll the newest write back (no sync call), which the next refresh replans.
//
// Nothing here throws for a storage fault: a read the store fails is `failed` (never `absent`, which means there is no file, so
// nobody rebuilds over one that did not read); a write fault is `false`.

const KEY_PREFIX = "stationbreak.lineup.v1.";
/** Copies of an unreadable file kept per account (Fire keeps three; here fixed slots, the first two never replaced). */
const ASIDE_SLOTS = 3;
const TAG = /^v[0-9]+-(to[0-9]+|rules7)$/;
/** No first start of a build that writes rules format 7 is earlier (Fire's `MoveMarkerClock.FLOOR_MS`, 2026-12-06 UTC). */
export const MOVE_MARKER_FLOOR_MS = 1_796_515_200_000;

/** What the store holds for an account. */
export type StoredText =
  | { readonly kind: "absent" }
  | { readonly kind: "failed" }
  | { readonly kind: "present"; readonly text: string };

/** The store key for `server` and `user`, or null when either is not a planner ID. */
export function lineupFileKey(server: string, user: string): string | null {
  return plannerKey(KEY_PREFIX, server, user);
}

export class LineupFileStore {
  constructor(private readonly kv: KeyValuePort) {}

  async load(server: string, user: string): Promise<StoredText> {
    const key = lineupFileKey(server, user);
    if (key === null) return { kind: "absent" };
    try {
      const text = await this.kv.getItem(key);
      if (text === null) return { kind: "absent" };
      // Never read what a save would refuse: it would look like a lineup that cannot be replaced.
      if (text.length > LineupLimits.MAX_FILE_BYTES) return { kind: "failed" };
      return { kind: "present", text };
    } catch {
      return { kind: "failed" };
    }
  }

  /** Replaces the account's text; false for an id with no file, a text over the file cap, or a failed write. */
  async save(server: string, user: string, text: string): Promise<boolean> {
    const key = lineupFileKey(server, user);
    if (key === null || text.length > LineupLimits.MAX_FILE_BYTES) return false;
    return this.attempt(() => this.kv.setItem(key, text));
  }

  /**
   * The account's move marker (Fire's `FileLineupStore.moveMarker`, ADR-0035), kept beside the lineup and not in it: the first
   * call records `nowMs` and every later one gives it back; `forget` (Reset channels here) leaves it, as Fire's reset does. A stored value that is not a number or is before the floor is
   * replaced; a future one is kept. Null (nothing moves) while the clock is before the floor, for an ID with no file, and
   * when it cannot be read or written.
   */
  async moveMarker(
    server: string,
    user: string,
    nowMs: number,
  ): Promise<bigint | null> {
    const key = lineupFileKey(server, user);
    if (key === null) return null;
    try {
      const held = (await this.kv.getItem(`${key}.move7`))?.trim() ?? "";
      if (/^[0-9]{1,18}$/.test(held) && Number(held) >= MOVE_MARKER_FLOOR_MS) {
        return BigInt(held);
      }
      if (nowMs < MOVE_MARKER_FLOOR_MS) return null;
      await this.kv.setItem(`${key}.move7`, String(Math.trunc(nowMs)));
      return BigInt(Math.trunc(nowMs));
    } catch {
      return null;
    }
  }

  /**
   * Moves an unreadable file out of the way: its `text` goes to the first free aside slot (the last slot is replaced once all
   * are taken, so the first ones outlast later bad files), then the file is removed. False, and the file untouched, when the
   * copy cannot be written.
   */
  async setAside(server: string, user: string, text: string): Promise<boolean> {
    const key = lineupFileKey(server, user);
    if (key === null) return false;
    return this.attempt(async () => {
      let slot = ASIDE_SLOTS - 1;
      for (let n = 0; n < ASIDE_SLOTS; n++) {
        if ((await this.kv.getItem(`${key}.unreadable.${n}`)) === null) {
          slot = n;
          break;
        }
      }
      await this.kv.setItem(`${key}.unreadable.${slot}`, text);
      await this.kv.removeItem(key);
    });
  }

  /** The aside copies of the account, in slot order. */
  async asideCopies(server: string, user: string): Promise<string[]> {
    const key = lineupFileKey(server, user);
    if (key === null) return [];
    const out: string[] = [];
    for (let n = 0; n < ASIDE_SLOTS; n++) {
      const text = await this.kv.getItem(`${key}.unreadable.${n}`);
      if (text !== null) out.push(text);
    }
    return out;
  }

  /**
   * Keeps a copy of the file as it stands under `tag` (`v3-to5`: the version it holds and the one about to replace it;
   * `v5-rules7`: before the first save that holds rules at format 7). The
   * first copy written stays. True when the copy exists afterwards or there is no file to copy.
   */
  async keepCopy(server: string, user: string, tag: string): Promise<boolean> {
    const key = lineupFileKey(server, user);
    if (key === null || !TAG.test(tag)) return false;
    return this.attempt(async () => {
      if ((await this.kv.getItem(`${key}.${tag}`)) !== null) return;
      const text = await this.kv.getItem(key);
      if (text !== null) await this.kv.setItem(`${key}.${tag}`, text);
    });
  }

  /** The copy kept under `tag`, or null. */
  async copy(
    server: string,
    user: string,
    tag: string,
  ): Promise<string | null> {
    const key = lineupFileKey(server, user);
    if (key === null || !TAG.test(tag)) return null;
    return this.kv.getItem(`${key}.${tag}`);
  }

  /** Deletes the account's file, its aside copies and its upgrade copies, and nothing of any other account. */
  async forget(server: string, user: string): Promise<boolean> {
    const key = lineupFileKey(server, user);
    if (key === null) return false;
    return this.attempt(async () => {
      await this.kv.removeItem(key);
      for (let n = 0; n < ASIDE_SLOTS; n++) {
        await this.kv.removeItem(`${key}.unreadable.${n}`);
      }
      for (let from = 1; from <= VERSION; from++) {
        await this.kv.removeItem(`${key}.v${from}-rules7`);
        for (let to = from + 1; to <= VERSION; to++) {
          await this.kv.removeItem(`${key}.v${from}-to${to}`);
        }
      }
    });
  }

  // Faults never throw: a failed call is a false.
  private async attempt(call: () => Promise<void>): Promise<boolean> {
    try {
      await call();
      return true;
    } catch {
      return false;
    }
  }
}
