// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { DATA_DIR, type FilePort } from "../platform/filePort";
import type { KeyValueStore } from "./keyValueStore";

// A plain key-value store over files, for a device that has no AsyncStorage native library (the stick, OS 2.0 TV Ship/536):
// one file per key under the app's data directory. Holds only what the app already keeps in the plain store (no secret:
// a secret reaches it only sealed). A save removes the old file, then writes (the platform's write rejects over an existing
// file), so a crash between the two, or a torn file, leaves nothing stored or something that does not decode: a deleted
// file and a torn one both read as nothing stored (every reader decodes strictly and fails closed). There is no A/B slot
// scheme here and no rename in the file API. Calls on one key run one after another, so a read never lands between a
// save's remove and its write, and two saves never overlap. The wait is bounded: nothing in the file API times out, so a call
// that never settles would otherwise hold every later call on its key (the session's own removal included) for the run; a
// call waits for its predecessor at most `CHAIN_WAIT_MS` (the keystore's native-call limit), then runs anyway.

/** The longest a call waits for the one before it on the same key. Same value as the keystore's `NATIVE_TIMEOUT_MS`. */
export const CHAIN_WAIT_MS = 5_000;

const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function pathOf(key: string): string {
  if (!KEY.test(key) || key.includes("..")) throw new Error("Bad key");
  // ".kv" keeps these apart from the session store's ".a" and ".b" slot files.
  return `${DATA_DIR}/${key}.kv`;
}

export function fileKeyValueStore(files: FilePort): KeyValueStore {
  // The last call queued on each key. A rejected call does not stop the next one (the chain waits for settling, not success).
  const tails = new Map<string, Promise<unknown>>();
  const inOrder = <T>(key: string, call: (path: string) => Promise<T>) => {
    const run = async (): Promise<T> => call(pathOf(key));
    const before = tails.get(key);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited =
      before === undefined
        ? Promise.resolve()
        : Promise.race([
            before,
            new Promise<void>((resolve) => {
              timer = setTimeout(resolve, CHAIN_WAIT_MS);
            }),
          ]).then(() => clearTimeout(timer));
    const done = waited.then(run, run);
    const tail = done.then(
      () => undefined,
      () => undefined,
    );
    tails.set(key, tail);
    tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return done;
  };
  return {
    getItem: (key) =>
      inOrder(key, async (path) =>
        (await files.exists(path)) ? files.read(path) : null,
      ),
    setItem: (key, value) =>
      inOrder(key, async (path) => {
        if (await files.exists(path)) await files.remove(path);
        await files.write(path, value);
      }),
    removeItem: (key) =>
      inOrder(key, async (path) => {
        if (await files.exists(path)) await files.remove(path);
      }),
  };
}
