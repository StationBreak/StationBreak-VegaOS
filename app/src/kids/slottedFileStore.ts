// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { DATA_DIR, type FilePort } from "../platform/filePort";
import type { KeyValuePort } from "@stationbreak/core";

// THE KIDS MODE LOCK'S OWN KEY-VALUE STORE, on files in two slots (Opus round one on #422). Two reasons it is not the device store:
//  - the device store picks AsyncStorage or files once per run and falls back to files when the native module cannot be loaded. A lock
//    armed in one backend reads as "never used" (lock off, no PIN) in the other. The lock's keys live in files ALWAYS, so the backend can
//    never change under it; a device with no file port gets a store whose every call rejects, which the lock reads as UNREADABLE.
//  - `fileKeyValueStore` removes the old file and then writes (the stick's write rejects over an existing file), so a force-stop between
//    the two leaves no value. Here a key has two slots; a write goes to the slot that does NOT hold the newest value and the newest
//    stays untouched until the new one is whole. A slot holds "<sequence>:<length>:<text>", so a torn slot (a crash mid-write) does not
//    parse and the other slot is read: an APP crash costs the last change, never the record. A POWER CUT is weaker: there is no fsync call,
//    so it can roll the newest write back (a wrong-PIN count undone, one reboot's worth of attempts); the design doc lists it as a device check
//    and an accepted cabinet-lock limit if the device shows it.
// A read that fails REJECTS (MUST 1). Calls on one key run one after another.

const SLOT_SUFFIXES = [".ks0", ".ks1"] as const;
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SLOT = /^([1-9][0-9]{0,14}):([0-9]+):/;

interface Slot {
  readonly path: string;
  readonly sequence: number; // 0 when the slot is absent or torn
  readonly text: string | null;
}

function pathsOf(key: string): string[] {
  if (!KEY.test(key) || key.includes("..")) throw new Error("Bad key");
  return SLOT_SUFFIXES.map((suffix) => `${DATA_DIR}/${key}${suffix}`);
}

async function readSlot(files: FilePort, path: string): Promise<Slot> {
  if (!(await files.exists(path))) return { path, sequence: 0, text: null };
  const raw = await files.read(path);
  const head = SLOT.exec(raw);
  if (head === null) return { path, sequence: 0, text: null };
  const body = raw.slice(head[0].length);
  if (body.length !== Number(head[2])) return { path, sequence: 0, text: null };
  return { path, sequence: Number(head[1]), text: body };
}

export function slottedFileKeyValueStore(files: FilePort): KeyValuePort {
  const tails = new Map<string, Promise<unknown>>();
  const inOrder = <T>(key: string, call: () => Promise<T>): Promise<T> => {
    const done = (tails.get(key) ?? Promise.resolve()).then(call, call);
    const tail = done.then(
      () => undefined,
      () => undefined,
    );
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return done;
  };
  const newest = async (
    paths: string[],
  ): Promise<{ slots: Slot[]; best: Slot | null }> => {
    const slots = [
      await readSlot(files, paths[0]!),
      await readSlot(files, paths[1]!),
    ];
    const best = slots.reduce<Slot | null>(
      (a, s) => (s.sequence > (a?.sequence ?? 0) ? s : a),
      null,
    );
    return { slots, best };
  };
  return {
    getItem: (key) =>
      inOrder(key, async () => (await newest(pathsOf(key))).best?.text ?? null),
    setItem: (key, value) =>
      inOrder(key, async () => {
        const paths = pathsOf(key);
        const { best } = await newest(paths);
        const next = `${(best?.sequence ?? 0) + 1}:${value.length}:${value}`;
        // A sequence that no longer fits the slot pattern (15 digits) could not be read back: refuse it, the old value stays.
        if (!SLOT.test(next)) throw new Error("sequence exhausted");
        // The slot that does not hold the newest value: cleared, then written. The newest is never touched.
        const target = best?.path === paths[0] ? paths[1]! : paths[0]!;
        if (await files.exists(target)) await files.remove(target);
        await files.write(target, next);
      }),
    removeItem: (key) =>
      inOrder(key, async () => {
        for (const path of pathsOf(key))
          if (await files.exists(path)) await files.remove(path);
      }),
  };
}
