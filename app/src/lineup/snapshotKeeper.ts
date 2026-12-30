// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KeyValuePort } from "@stationbreak/core";
import {
  isStepsCancelled,
  runAsync,
  type StepOptions,
  type YieldNow,
} from "@stationbreak/core";
import { LOAD_BUDGET_MS } from "../data/plan";
import { pacingNow } from "../data/pacingClock";
import {
  decodeSnapshotSteps,
  encodeSnapshotSteps,
  MAX_SNAPSHOT_CHARS,
  type StoredSnapshot,
} from "../data/snapshotFile";
import type { BuiltSnapshot } from "../data/snapshotBuilder";
import { yieldNow } from "../data/yieldNow";

// The library snapshot kept between starts: what the Fire app keeps in its Room cache (data/library), over the two-slot file store the
// lineup and the Kids Mode lock use (kids/slottedFileStore.ts). ONE file for the device, which names its account inside: Fire keeps
// the library of the signed-in account only (`AccountCache.useAccount` deletes every other account's rows, `forget` deletes the
// signed-out account's), and one file makes that true here without listing keys. Sign-out clears it (`clear`); Reset channels does not
// (Fire's reset re-plans and never touches the library cache). A file of another account is never used, and the next write replaces it.
//
// Nothing here throws for a storage fault or a file that does not read: a read says why it gave nothing, a write is true or false.
// Reading and writing are paced (data/snapshotFile.ts is steps), so a big library does not hold the JS thread.

const KEY = "stationbreak.snapshot.v1";

/** What a read found (fixed words for the debug trace). */
export type SnapshotRead =
  | { readonly kind: "present"; readonly snapshot: StoredSnapshot }
  | { readonly kind: "absent" }
  | { readonly kind: "failed" }
  | { readonly kind: "invalid" }
  | { readonly kind: "other" };

export class SnapshotKeeper {
  // Bumped by `clear`: a write that began before it is dropped, so a sign-out is never undone by a save that was still encoding.
  private epoch = 0;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly kv: KeyValuePort,
    private readonly pacing: Partial<StepOptions> = {},
  ) {}

  /** The account's snapshot, or why there is none. Never throws. */
  async read(
    server: string,
    user: string,
    isLive?: () => boolean,
    pause?: YieldNow,
  ): Promise<SnapshotRead> {
    let text: string | null;
    try {
      text = await this.inOrder(() => this.kv.getItem(KEY));
    } catch {
      return { kind: "failed" };
    }
    if (text === null) return { kind: "absent" };
    try {
      const decoded = await runAsync(
        decodeSnapshotSteps(text),
        this.options(isLive, pause),
      );
      if (decoded.kind === "invalid") return { kind: "invalid" };
      const mine =
        decoded.snapshot.server === server && decoded.snapshot.user === user;
      return mine
        ? { kind: "present", snapshot: decoded.snapshot }
        : { kind: "other" };
    } catch (e) {
      if (isStepsCancelled(e)) return { kind: "failed" };
      return { kind: "invalid" };
    }
  }

  /**
   * Replaces the file with `built` for the account: the stamp it was kept under, or false when it was refused, dropped by a
   * sign-out, or not written. Never throws.
   */
  async write(
    server: string,
    user: string,
    built: BuiltSnapshot,
    isLive?: () => boolean,
    pause?: YieldNow,
  ): Promise<string | false> {
    const began = this.epoch;
    try {
      const { text, stamp } = await runAsync(
        encodeSnapshotSteps(server, user, built),
        this.options(isLive, pause),
      );
      if (text.length > MAX_SNAPSHOT_CHARS) return false;
      return await this.inOrder(async () => {
        if (this.epoch !== began) return false;
        await this.kv.setItem(KEY, text);
        return stamp;
      });
    } catch {
      return false;
    }
  }

  /** Deletes the file whoever it is for (sign-out: the signed-in account is the only one there is). True when none remains. Never throws. */
  async clear(): Promise<boolean> {
    this.epoch += 1;
    try {
      await this.inOrder(() => this.kv.removeItem(KEY));
      return true;
    } catch {
      return false;
    }
  }

  private options(isLive?: () => boolean, pause?: YieldNow): StepOptions {
    return {
      pause: this.pacing.pause ?? pause ?? yieldNow,
      now: this.pacing.now ?? pacingNow,
      budgetMs: this.pacing.budgetMs ?? LOAD_BUDGET_MS,
      isLive,
    };
  }

  // Reads, writes and the delete of the one key run one after another.
  private inOrder<T>(call: () => Promise<T>): Promise<T> {
    const done = this.tail.then(call, call);
    this.tail = done.then(
      () => undefined,
      () => undefined,
    );
    return done;
  }
}
