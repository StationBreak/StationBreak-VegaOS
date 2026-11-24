// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { FilePort } from "../keystore/cryptoFileStore";
import type { KeyValueStore } from "./deviceStore";

// A plain key-value store over files, for a device that has no AsyncStorage native library (the stick, OS 2.0 TV Ship/536):
// one file per key under the app's data directory. Holds only what the app already keeps in the plain store (no secret:
// a secret reaches it only sealed). A save removes the old file, then writes: a crash between, or a torn file, reads as nothing
// stored (every reader decodes strictly and fails closed).

const DATA_DIR = "/data";
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

function pathOf(key: string): string {
  if (!KEY.test(key) || key.includes("..")) throw new Error("Bad key");
  // ".kv" keeps these apart from the session store's ".a" and ".b" slot files.
  return `${DATA_DIR}/${key}.kv`;
}

export function fileKeyValueStore(files: FilePort): KeyValueStore {
  return {
    async getItem(key) {
      const path = pathOf(key);
      return (await files.exists(path)) ? files.read(path) : null;
    },
    async setItem(key, value) {
      const path = pathOf(key);
      // The platform's write rejects over an existing file, so the old one goes first (as in the session store). A crash
      // between the two leaves nothing stored, which every reader treats as "nothing"; a failed removal rejects the save.
      if (await files.exists(path)) await files.remove(path);
      await files.write(path, value);
    },
    async removeItem(key) {
      const path = pathOf(key);
      if (await files.exists(path)) await files.remove(path);
    },
  };
}
