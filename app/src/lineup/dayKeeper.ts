// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KeyValuePort } from "@stationbreak/core";
import type {
  DayAccount,
  DaySnapshotEvent,
  DayStore,
  StoredText,
} from "@stationbreak/core/src/engine/lineup/persistedDays";
import { plannerKey } from "../channels/choicesStore";
import { trace } from "../debugTrace";

// The built days kept between starts: Fire's `FileDayStore` (data:settings), the `DayStore` port of `PersistedDays`
// (core/engine/lineup/persistedDays.ts), over the two-slot file store the lineup and the snapshot use (kids/slottedFileStore.ts).
// A file is one key (the days.v1 family, then the server, the user and the name); the store has no directory to list, so one
// more key, the family's index, lists the files there are. Like Fire's, it keeps the signed-in account's days only: a write for one
// account deletes every other account's files (`useAccount`), and sign-out deletes them all (`clear`; Fire's `forget`).
//
// A write puts the name in the index first and then writes the file, a delete removes the file first and then the name, so a fault
// between the two leaves a name with no file (harmless: a read says absent), never a file nobody lists. Nothing here throws for a
// storage fault: a read says why it gave nothing, a write or a delete is true or false. The days are ids and numbers, never a
// title; they are not logged.

const PREFIX = "stationbreak.days.v1.";
const INDEX = `${PREFIX}index`;
/** The longest key the slotted file store takes (kids/slottedFileStore.ts). */
const MAX_KEY = 128;
const NAME = /^[0-9a-z_-]{1,64}$/;
const LISTED = /^([0-9a-f]{32})\.([0-9a-f]{32})\.([0-9a-z_-]{1,64})$/;

export class DayKeeper implements DayStore {
  private tail: Promise<unknown> = Promise.resolve();
  // Bumped by `clear`: a write that began before it is dropped, so a sign-out is never undone by a save that was still running.
  private epoch = 0;

  constructor(private readonly kv: KeyValuePort) {}

  read(account: DayAccount, name: string): Promise<StoredText> {
    const key = fileKey(account, name);
    if (key === null) return Promise.resolve({ kind: "absent" });
    return this.inOrder(async () => {
      try {
        const text = await this.kv.getItem(key);
        return text === null ? { kind: "absent" } : { kind: "present", text };
      } catch {
        return { kind: "failed" };
      }
    });
  }

  async write(
    account: DayAccount,
    name: string,
    text: string,
  ): Promise<boolean> {
    const key = fileKey(account, name);
    if (key === null) return false;
    const began = this.epoch;
    return this.inOrder(async () => {
      if (this.epoch !== began) return false;
      try {
        const listed = await this.listed();
        const mine = `${account.server}.${account.user}`;
        const others = listed.filter((entry) => !entry.startsWith(`${mine}.`));
        const own = listed.filter((entry) => entry.startsWith(`${mine}.`));
        const entry = `${mine}.${name}`;
        const next = own.includes(entry) ? own : [...own, entry];
        await this.kv.setItem(INDEX, JSON.stringify(next));
        await this.kv.setItem(key, text);
        // Another account's days go: this is the signed-in one (`useAccount`).
        for (const other of others) await this.kv.removeItem(PREFIX + other);
        return true;
      } catch {
        return false;
      }
    });
  }

  names(account: DayAccount): Promise<string[]> {
    return this.inOrder(async () => {
      try {
        const prefix = `${account.server}.${account.user}.`;
        return (await this.listed())
          .filter((entry) => entry.startsWith(prefix))
          .map((entry) => entry.slice(prefix.length));
      } catch {
        return [];
      }
    });
  }

  delete(account: DayAccount, name: string): Promise<boolean> {
    const key = fileKey(account, name);
    if (key === null) return Promise.resolve(false);
    return this.inOrder(async () => {
      try {
        await this.kv.removeItem(key);
        const entry = `${account.server}.${account.user}.${name}`;
        await this.kv.setItem(
          INDEX,
          JSON.stringify((await this.listed()).filter((e) => e !== entry)),
        );
        return true;
      } catch {
        return false;
      }
    });
  }

  /** Deletes every file whoever it is for (sign-out: the signed-in account is the only one there is). True when none remains. */
  clear(): Promise<boolean> {
    this.epoch += 1;
    return this.inOrder(async () => {
      try {
        for (const entry of await this.listed()) {
          await this.kv.removeItem(PREFIX + entry);
        }
        await this.kv.removeItem(INDEX);
        return true;
      } catch {
        return false;
      }
    });
  }

  // The names in the index that are ours; a missing or damaged index lists nothing. A read that fails throws.
  private async listed(): Promise<string[]> {
    const text = await this.kv.getItem(INDEX);
    if (text === null) return [];
    try {
      const parsed = JSON.parse(text) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter(
            (e): e is string => typeof e === "string" && LISTED.test(e),
          )
        : [];
    } catch {
      return [];
    }
  }

  // Reads, writes and deletes run one after another.
  private inOrder<T>(call: () => Promise<T>): Promise<T> {
    const done = this.tail.then(call, call);
    this.tail = done.then(
      () => undefined,
      () => undefined,
    );
    return done;
  }
}

function fileKey(account: DayAccount, name: string): string | null {
  if (!NAME.test(name)) return null;
  const key = plannerKey(PREFIX, account.server, account.user);
  if (key === null) return null;
  const full = `${key}.${name}`;
  return full.length <= MAX_KEY ? full : null;
}

/** What became of a read or write of the days, as a debug trace line: fixed words and whole milliseconds only. */
export function traceDays(event: DaySnapshotEvent): void {
  switch (event.kind) {
    case "Hit":
      trace("days:disk", "hit", event.ms);
      break;
    case "Miss":
      trace("days:disk", event.reason.toLowerCase());
      break;
    case "Saved":
      trace("days:disk", "saved", event.ms);
      break;
    case "SaveFailed":
      trace("days:disk", "savefailed");
      break;
  }
}
