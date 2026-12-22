// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  decodeLineupSteps,
  encodeLineupSteps,
  type DecodedLineup,
} from "@stationbreak/core";
import {
  canHoldAddedMark,
  type Lineup,
} from "@stationbreak/core";
import {
  refreshMeta,
  type RefreshMeta,
} from "@stationbreak/core";
import { LineupLimits } from "@stationbreak/core";
import {
  runAsync,
  type StepOptions,
  type YieldNow,
} from "@stationbreak/core";
import { decodeUtf8StrictSteps } from "@stationbreak/core";
import { LOAD_BUDGET_MS, stepOptionsOf } from "../data/plan";
import { trace } from "../debugTrace";
import { LineupFileStore, lineupFileKey } from "./lineupFileStore";

// The stored lineup of each account, loaded and saved as the Fire app's `LineupService` does (core/domain/lineup/LineupService.kt:
// `startOf`, `saveVerified`, `keepUpgradeCopy`, `setAside`, `forget`). Stored data is never destroyed:
//  - nothing stored: the account is new, plan from nothing and save;
//  - a lineup of this account: plan from it and save;
//  - a file of a newer version, or one that did not read just now: plan in memory for this run only, never save or set it aside;
//  - an unreadable file (or another account's lineup): a copy is set aside first, then plan from nothing and save. A copy that
//    cannot be written leaves the file, which is then never written over.
// The refresh plans outside that queue (Fire holds its mutex over the whole refresh), so its save says which `revision` it
// started from and is refused, in the queue, when the file was written since.
// A save writes only bytes that read back to a lineup of this account with the same viewer marks; before a file of a higher
// version replaces one of a lower, the old file is copied once (`v3-to5`). Calls on one account run one after another.
// Reading and writing the file are paced (the codec is steps, core engine/lineup/lineupCodec.ts): a file of a megabyte is seconds of
// JS on a Fire TV stick, and a thread monitor kills an app that does not answer for five (#462). A file that reads the same as the
// last one this keeper decoded (or saved) is not decoded again: the refresh behind the screen starts the account a second time.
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
  /** How many writes this keeper had made for the account; `save` takes it back to refuse writing over a later one. */
  readonly revision: number;
}

/** What this keeper knows of the file on disk, for the one upgrade copy a save makes. */
type Disk =
  | { readonly kind: "unknown" }
  | { readonly kind: "noFile" }
  | { readonly kind: "version"; readonly value: number };

/** The last text this keeper decoded or saved for an account, with what it decodes to (decoding is a pure function of the text). */
interface Decoded {
  readonly text: string;
  readonly result: DecodedLineup;
}

interface Entry {
  disk: Disk;
  decoded: Decoded | null;
  writable: boolean;
  revision: number;
  tail: Promise<unknown>;
}

const NOTHING: Omit<LineupStart, "revision"> = {
  lineup: null,
  meta: refreshMeta(),
  writable: false,
  reason: "noAccount",
};

export class LineupKeeper {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly store: LineupFileStore,
    private readonly pacing: Partial<StepOptions> = {},
  ) {}

  /** Reads the account's file and says where a plan starts. Never throws. */
  start(server: string, user: string, pause?: YieldNow): Promise<LineupStart> {
    return this.locked(
      server,
      user,
      async (entry) => {
        const start =
          lineupFileKey(server, user) === null
            ? NOTHING
            : await this.startOf(server, user, entry, pause);
        entry.writable = start.writable;
        trace("lineup:start", start.reason);
        return { ...start, revision: entry.revision };
      },
      { ...NOTHING, reason: "readFailed", revision: 0 },
    );
  }

  /**
   * Saves `lineup` and `meta` when the last start allowed it and the bytes read back as this account's lineup with the same
   * marks; false otherwise (the file as it was). With `since` (a start's `revision`), "changed" and nothing written when the
   * account was saved or forgotten after that start. Never throws.
   */
  save(
    server: string,
    user: string,
    lineup: Lineup,
    meta: RefreshMeta,
    pause?: YieldNow,
    since?: number,
  ): Promise<boolean | "changed"> {
    return this.locked<boolean | "changed">(
      server,
      user,
      async (entry) => {
        if (since !== undefined && since !== entry.revision) {
          trace("lineup:save", "changed");
          return "changed";
        }
        if (!entry.writable) return false;
        const bytes = await runAsync(
          encodeLineupSteps(lineup, meta),
          this.options(pause),
        );
        if (bytes.length > LineupLimits.MAX_FILE_BYTES) return false;
        const back = await runAsync(
          decodeLineupSteps(bytes),
          this.options(pause),
        );
        if (
          back.kind !== "loaded" ||
          !owns(back.lineup, server, user) ||
          marksOf(lineup).join() !== marksOf(back.lineup).join()
        ) {
          trace("lineup:save", "rejected");
          return false;
        }
        const text = await runAsync(
          decodeUtf8StrictSteps(bytes),
          this.options(pause),
        );
        if (
          text === null ||
          !(await this.diskKnown(server, user, entry, pause))
        ) {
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
        // Before the write: one that fails or is cut off may still have changed the file.
        entry.revision += 1;
        const saved = await this.store.save(server, user, text);
        entry.disk = saved
          ? { kind: "version", value: back.fileVersion }
          : { kind: "unknown" };
        // What the file now holds reads as `back`: the next start finds it here and decodes nothing.
        entry.decoded = saved ? { text, result: back } : null;
        trace("lineup:save", saved ? "saved" : "failed");
        return saved;
      },
      false,
    );
  }

  /** Whether the account was saved or forgotten since `revision`: for giving a plan up early. `save`'s own check is the guard. */
  changedSince(server: string, user: string, revision: number): boolean {
    return (this.entries.get(`${server}.${user}`)?.revision ?? 0) !== revision;
  }

  /** Deletes the account's lineup, its upgrade copies and its aside copies. True when none remains. Never throws. */
  forget(server: string, user: string): Promise<boolean> {
    return this.locked(
      server,
      user,
      async (entry) => {
        entry.revision += 1;
        const gone = await this.store.forget(server, user);
        entry.disk = gone ? { kind: "noFile" } : { kind: "unknown" };
        entry.decoded = null;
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
    pause?: YieldNow,
  ): Promise<Omit<LineupStart, "revision">> {
    const stored = await this.store.load(server, user);
    if (stored.kind === "failed") {
      return { ...NOTHING, reason: "readFailed" };
    }
    if (stored.kind === "absent") {
      entry.disk = { kind: "noFile" };
      return { ...NOTHING, writable: true, reason: "new" };
    }
    const decoded = await this.decodeStored(entry, stored.text, pause);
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
    pause?: YieldNow,
  ): Promise<boolean> {
    if (entry.disk.kind !== "unknown") return true;
    const stored = await this.store.load(server, user);
    if (stored.kind === "absent") {
      entry.disk = { kind: "noFile" };
      return true;
    }
    if (stored.kind === "failed") return false;
    const decoded = await this.decodeStored(entry, stored.text, pause);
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

  // What `text` decodes to, paced; the last text decoded or saved for the account is answered from `entry` (same text, same
  // lineup: nothing in the decode reads anything but the text).
  private async decodeStored(
    entry: Entry,
    text: string,
    pause?: YieldNow,
  ): Promise<DecodedLineup> {
    if (entry.decoded?.text === text) return entry.decoded.result;
    const result = await runAsync(
      decodeLineupSteps(new TextEncoder().encode(text)),
      this.options(pause),
    );
    entry.decoded = { text, result };
    return result;
  }

  // The pacing the keeper was given wins; `pause` is the caller's profile (background work), else `yieldNow`.
  private options(pause?: YieldNow): StepOptions {
    return stepOptionsOf(this.pacing, LOAD_BUDGET_MS, pause);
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
        decoded: null,
        writable: false,
        revision: 0,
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
