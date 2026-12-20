// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// WHERE THE KIDS MODE LOCK IS KEPT (reference `KidsLockStore` / `DataStoreKidsLockStore`; docs/design/kids-lock-pin-storage.md sections 4.1,
// 4.2 and 8): one JSON text under `stationbreak.kidslock.v1` and an "armed" marker under `stationbreak.kidslock.armed`, in the app's
// plain key-value store. The marker is written (and read back) BEFORE the first PIN's record, so a record lost after a PIN was set
// is not "no PIN yet": a missing record beside the marker is UNREADABLE. Fails closed: any read error on either key, a record that
// does not decode, one beside the marker with no PIN, is unreadable; a write that fails changes nothing the lock then reads as set.
//
// MUST 2: no code but this store writes or removes either key (the marker's key is permanent and unversioned, outside any prefix
// a wipe could take; app/src/kids/lockKeysUse.test.ts reads the source for it). MUST 1: the port's rejections are passed through,
// not turned into null. The marker is removed in one place only, the first-PIN failure path (`update`).

import {
  EMPTY_RECORD,
  decodeRecord,
  encodeRecord,
  type KidsLockRecord,
} from "./kidsLockRecord";
import type { KeyValuePort } from "./ports";

export const RECORD_KEY = "stationbreak.kidslock.v1";
export const ARMED_KEY = "stationbreak.kidslock.armed";
const ARMED_VALUE = "1";

/** What the store reads: a record, or "unreadable" (on, narrowest cap, no PIN; nothing can write over it). */
export type StoredLock =
  | { readonly readable: true; readonly record: KidsLockRecord }
  | { readonly readable: false };

export class StoreUnavailable extends Error {
  constructor() {
    super("The Kids Mode lock cannot be read or written");
    this.name = "StoreUnavailable";
  }
}

export interface KidsLockStore {
  /** Never rejects: whatever goes wrong is `{ readable: false }`. */
  read(): Promise<StoredLock>;
  /** Replaces the record with `change` of it and returns once it is stored. Rejects with `StoreUnavailable` when it could not be read or written; then the lock reads as it did. */
  update(
    change: (record: KidsLockRecord) => KidsLockRecord,
  ): Promise<KidsLockRecord>;
}

export function keyValueKidsLockStore(kv: KeyValuePort): KidsLockStore {
  const read = async (): Promise<StoredLock> => {
    try {
      // Each key on its own: an error on either is unreadable, whatever the other says.
      const [text, armed] = await Promise.all([
        kv.getItem(RECORD_KEY),
        kv.getItem(ARMED_KEY),
      ]);
      if (text === null) {
        // No record: a lock never used, unless a first PIN was armed (the record was lost, or a first write died halfway).
        return armed === null
          ? { readable: true, record: EMPTY_RECORD }
          : { readable: false };
      }
      const record = decodeRecord(text);
      if (record === null) return { readable: false };
      if (armed !== null && record.pin === null) return { readable: false };
      return { readable: true, record };
    } catch {
      return { readable: false };
    }
  };

  // The one place the marker is taken away.
  const disarm = (): Promise<void> => kv.removeItem(ARMED_KEY);

  const updateNow = async (
    change: (record: KidsLockRecord) => KidsLockRecord,
  ): Promise<KidsLockRecord> => {
    const before = await read();
    if (!before.readable) throw new StoreUnavailable();
    let next: KidsLockRecord;
    let text: string;
    try {
      next = change(before.record);
      text = encodeRecord(next);
    } catch {
      throw new StoreUnavailable();
    }
    const firstPin = before.record.pin === null && next.pin !== null;
    // A PIN forgotten (the recovery's reset): the marker goes first, since a record with no PIN beside the marker reads as unreadable.
    const forgotten = before.record.pin !== null && next.pin === null;
    try {
      if (forgotten) await disarm();
      if (firstPin) await arm(kv);
      await kv.setItem(RECORD_KEY, text);
    } catch {
      // A first PIN that did not land takes its marker back, so the lock is "no PIN yet" again. If even that fails the marker stays
      // with no record: unreadable, the safe side. A reset that did not land puts its marker back: the PIN is still there.
      if (firstPin) await disarm().catch(() => undefined);
      if (forgotten) await arm(kv).catch(() => undefined);
      throw new StoreUnavailable();
    }
    return next;
  };

  // Updates run one after another on one store, so two callers (two lock objects over it) never read the same record and both write.
  let tail: Promise<unknown> = Promise.resolve();
  const update: KidsLockStore["update"] = (change) => {
    const run = tail.then(
      () => updateNow(change),
      () => updateNow(change),
    );
    tail = run.catch(() => undefined);
    return run;
  };

  return { read, update };
}

// The marker, written and read back (the key-value store has no transaction: the read-back is what says it is there).
async function arm(kv: KeyValuePort): Promise<void> {
  await kv.setItem(ARMED_KEY, ARMED_VALUE);
  if ((await kv.getItem(ARMED_KEY)) !== ARMED_VALUE)
    throw new Error("marker not stored");
}
