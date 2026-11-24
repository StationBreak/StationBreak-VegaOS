// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { FilePort } from "../keystore/cryptoFileStore";
import type { KeyValueStore } from "./deviceStore";

// A plain key-value store over files, for a device that has no AsyncStorage native library (the stick, OS 2.0 TV Ship/536):
// one file per key under the app's data directory. Holds only what the app already keeps in the plain store (no secret:
// a secret reaches it only sealed). A write is not atomic: a torn file does not read back as what was written, and every
// reader of this store already treats that as nothing stored (strict decode, fail closed).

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
      await files.write(pathOf(key), value);
    },
    async removeItem(key) {
      const path = pathOf(key);
      if (await files.exists(path)) await files.remove(path);
    },
  };
}
