// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  decodeLineup,
  encodeLineup,
} from "@stationbreak/core/src/engine/lineup/lineupCodec";
import {
  canHoldAddedMark,
  type Lineup,
} from "@stationbreak/core/src/engine/lineup/lineup";
import {
  refreshMeta,
  type RefreshMeta,
} from "@stationbreak/core/src/engine/lineup/refreshMeta";
import { LineupLimits } from "@stationbreak/core/src/model/lineupLimits";
import { decodeUtf8Strict } from "@stationbreak/core/src/primitives/utf8";
import { trace } from "../debugTrace";
import { LineupFileStore, lineupFileKey } from "./lineupFileStore";

// The stored lineup of each account, loaded and saved as the Fire app's `LineupService` does (core/domain/lineup/LineupService.kt:
// `startOf`, `saveVerified`, `keepUpgradeCopy`, `setAside`, `forget`). Stored data is never destroyed:
//  - nothing stored: the account is new, plan from nothing and save;
//  - a lineup of this account: plan from it and save;
//  - a file of a newer version, or one that did not read just now: plan in memory for this run only, never save or set it aside;
//  - an unreadable file (or another account's lineup): a copy is set aside first, then plan from nothing and save. A copy that
//    cannot be written leaves the file, which is then never written over.
// A save writes only bytes that read back to a lineup of this account with the same viewer marks; before a file of a higher
// version replaces one of a lower, the old file is copied once (`v3-to5`). Calls on one account run one after another.
// What Fire does and this does not: the repair record (`TodayRepairs`) and the rules-upgrade rewrite (not ported), the
// "refresh whose save failed is not published" rule (here the lineup in use is the one planned), reports (`LineupEvent`)
// beyond a debug trace line of fixed words.

/** Why a start gave the lineup it did (fixed words, for the debug trace). */
export type StartReason =
  | "new"
  | "loaded"
  | "newerVersion"
  | "readFailed"
  | "setAside"
  | "leftAlone"
  | "noAccount";

/** Where a plan starts: the stored lineup (null: from nothing), its meta, and whether the result may be saved. */
export interface LineupStart {
  readonly lineup: Lineup | null;
  readonly meta: RefreshMeta;
  readonly writable: boolean;
  readonly reason: StartReason;
}

/** What this keeper knows of the file on disk, for the one upgrade copy a save makes. */
type Disk =
  | { readonly kind: "unknown" }
  | { readonly kind: "noFile" }
  | { readonly kind: "version"; readonly value: number };

interface Entry {
  disk: Disk;
  writable: boolean;
  tail: Promise<unknown>;
}

const NOTHING: LineupStart = {
  lineup: null,
  meta: refreshMeta(),
  writable: false,
  reason: "noAccount",
};

export class LineupKeeper {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly store: LineupFileStore) {}

  /** Reads the account's file and says where a plan starts. Never throws. */
  start(server: string, user: string): Promise<LineupStart> {
    return this.locked(
      server,
      user,
      async (entry) => {
        const start =
          lineupFileKey(server, user) === null
            ? NOTHING
            : await this.startOf(server, user, entry);
        entry.writable = start.writable;
        trace("lineup:start", start.reason);
        return start;
      },
      { ...NOTHING, reason: "readFailed" },
    );
  }

  /**
   * Saves `lineup` and `meta` when the last start allowed it and the bytes read back as this account's lineup with the same
   * marks; false otherwise (the file as it was). Never throws.
   */
  save(
    server: string,
    user: string,
    lineup: Lineup,
    meta: RefreshMeta,
  ): Promise<boolean> {
    return this.locked(
      server,
      user,
      async (entry) => {
        if (!entry.writable) return false;
        const bytes = encodeLineup(lineup, meta);
        if (bytes.length > LineupLimits.MAX_FILE_BYTES) return false;
        const back = decodeLineup(bytes);
        if (
          back.kind !== "loaded" ||
          !owns(back.lineup, server, user) ||
          marksOf(lineup).join() !== marksOf(back.lineup).join()
        ) {
          trace("lineup:save", "rejected");
          return false;
        }
        const text = decodeUtf8Strict(bytes);
        if (text === null || !(await this.diskKnown(server, user, entry))) {
          return false;
        }
        const disk = entry.disk;
        if (disk.kind === "version" && back.fileVersion > disk.value) {
          await this.store.keepCopy(
            server,
            user,
            `v${disk.value}-to${back.fileVersion}`,
          );
        }
        const saved = await this.store.save(server, user, text);
        entry.disk = saved
          ? { kind: "version", value: back.fileVersion }
          : { kind: "unknown" };
        trace("lineup:save", saved ? "saved" : "failed");
        return saved;
      },
      false,
    );
  }

  /** Deletes the account's lineup, its upgrade copies and its aside copies. True when none remains. Never throws. */
  forget(server: string, user: string): Promise<boolean> {
    return this.locked(
      server,
      user,
      async (entry) => {
        const gone = await this.store.forget(server, user);
        entry.disk = gone ? { kind: "noFile" } : { kind: "unknown" };
        entry.writable = gone;
        return gone;
      },
      false,
    );
  }

  private async startOf(
    server: string,
    user: string,
    entry: Entry,
  ): Promise<LineupStart> {
    const stored = await this.store.load(server, user);
    if (stored.kind === "failed") {
      return { ...NOTHING, reason: "readFailed" };
    }
    if (stored.kind === "absent") {
      entry.disk = { kind: "noFile" };
      return { ...NOTHING, writable: true, reason: "new" };
    }
    const decoded = decodeStored(stored.text);
    if (decoded.kind === "loaded" && owns(decoded.lineup, server, user)) {
      entry.disk = { kind: "version", value: decoded.fileVersion };
      return {
        lineup: decoded.lineup,
        meta: decoded.meta,
        writable: true,
        reason: "loaded",
      };
    }
    if (decoded.kind === "newerVersion") {
      entry.disk = { kind: "version", value: decoded.version };
      return { ...NOTHING, reason: "newerVersion" };
    }
    // Unreadable, or another account's lineup: out of the way first. One that will not move is never written over.
    if (await this.store.setAside(server, user, stored.text)) {
      entry.disk = { kind: "noFile" };
      return { ...NOTHING, writable: true, reason: "setAside" };
    }
    return { ...NOTHING, reason: "leftAlone" };
  }

  // True when the keeper knows what is on disk. After a save that failed or was cut off the file may be either: it is read
  // again, and only a lineup of this account (or no file) may be written over.
  private async diskKnown(
    server: string,
    user: string,
    entry: Entry,
  ): Promise<boolean> {
    if (entry.disk.kind !== "unknown") return true;
    const stored = await this.store.load(server, user);
    if (stored.kind === "absent") {
      entry.disk = { kind: "noFile" };
      return true;
    }
    if (stored.kind === "failed") return false;
    const decoded = decodeStored(stored.text);
    if (decoded.kind === "loaded" && owns(decoded.lineup, server, user)) {
      entry.disk = { kind: "version", value: decoded.fileVersion };
      return true;
    }
    if (decoded.kind === "newerVersion") {
      entry.disk = { kind: "version", value: decoded.version };
    }
    entry.writable = false;
    return false;
  }

  // One call at a time per account (Fire's mutex); a call that fails does not stop the next.
  private locked<T>(
    server: string,
    user: string,
    run: (entry: Entry) => Promise<T>,
    onFault: T,
  ): Promise<T> {
    const key = `${server}.${user}`;
    let entry = this.entries.get(key);
    if (entry === undefined) {
      entry = {
        disk: { kind: "unknown" },
        writable: false,
        tail: Promise.resolve(),
      };
      this.entries.set(key, entry);
    }
    const mine = entry;
    const done = mine.tail.then(
      () => run(mine),
      () => run(mine),
    );
    mine.tail = done.catch(() => undefined);
    // Nothing here throws for stored data: a fault is nothing stored and nothing saved, and the account is not written again.
    return done.catch(() => {
      mine.writable = false;
      return onFault;
    });
  }
}

function decodeStored(text: string): ReturnType<typeof decodeLineup> {
  return decodeLineup(new TextEncoder().encode(text));
}

function owns(lineup: Lineup, server: string, user: string): boolean {
  return lineup.serverId === server && lineup.userId === user;
}

// What each channel's mark is once the file has taken it: an "added" the file cannot hold is a "touched".
function marksOf(lineup: Lineup): string[] {
  return lineup.channels.map((c) =>
    c.viewerChoice === "added" && !canHoldAddedMark(c.source)
      ? "touched"
      : c.viewerChoice,
  );
}
