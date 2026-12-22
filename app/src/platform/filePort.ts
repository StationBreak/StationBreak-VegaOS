// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The app's files, over Amazon's `kepler-file-system`: text files by absolute path. Used by the crypto-file session store
// (keystore/) and by the plain key-value store for a device with no AsyncStorage (storage/); neither depends on the other.

/** The app's data directory, where both stores keep their files. */
export const DATA_DIR = "/data";

const TEXT_ENCODING = "UTF-8";

/** The files the stores need. The real one is `findFilePort`. */
export interface FilePort {
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<string>;
  /** Replaces the file's whole content; it need not be atomic. Rejects over an existing file on the stick: remove first. */
  write(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
  /** The names (or paths) of a directory's entries; absent where a stand-in cannot list. */
  list?(path: string): Promise<string[]>;
}

/** The part of `KeplerFileSystem` this store calls. */
export interface FileSystemModule {
  exists(path: string): Promise<boolean>;
  readFileAsString(path: string, encoding: string): Promise<string>;
  writeStringToFile(
    path: string,
    content: string,
    encoding: string,
  ): Promise<number>;
  removeFile(path: string): Promise<void>;
  getEntries?(path: string): Promise<string[]>;
}

export function filePortOf(fs: FileSystemModule): FilePort {
  return {
    exists: (path) => fs.exists(path),
    read: (path) => fs.readFileAsString(path, TEXT_ENCODING),
    async write(path, text) {
      await fs.writeStringToFile(path, text, TEXT_ENCODING);
    },
    remove: (path) => fs.removeFile(path),
    list: async (path) => (await fs.getEntries?.(path)) ?? [],
  };
}

/** The real file port, or null when the file system package cannot be loaded here. Never throws. */
export function findFilePort(): FilePort | null {
  try {
    const fsModule = require("@amazon-devices/kepler-file-system") as {
      KeplerFileSystem?: FileSystemModule;
    };
    return fsModule.KeplerFileSystem === undefined
      ? null
      : filePortOf(fsModule.KeplerFileSystem);
  } catch {
    return null;
  }
}
