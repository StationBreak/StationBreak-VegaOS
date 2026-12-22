// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// MUSTs 2, 8 and 11 of docs/design/kids-lock-pin-storage.md, as source scans (the repo's way of pinning a "nothing else does this"):
// nobody but the lock's store names the lock's keys; no wipe, prefix delete or key listing exists that could take them; the lock reads
// no keystore module; no debug or export path lists the stored keys. A new call site that matches fails here until someone looks.

export {};
declare const __dirname: string;
interface Dirent {
  name: string;
  isDirectory(): boolean;
}
const fs = jest.requireActual<{
  readdirSync(dir: string, o: { withFileTypes: true }): Dirent[];
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");
const path = jest.requireActual<{
  join(...parts: string[]): string;
  relative(from: string, to: string): string;
}>("path");

const root = path.join(__dirname, "..", "..", "..");

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name !== "node_modules" &&
        entry.name !== "__tests__" &&
        entry.name !== "testing"
      )
        out.push(...sources(file));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(file);
    }
  }
  return out;
}

const all = [
  ...sources(path.join(root, "app", "src")),
  ...sources(path.join(root, "packages", "core", "src")),
  ...sources(path.join(root, "packages", "jellyfin", "src")),
].map((file) => ({
  file: path.relative(root, file),
  text: fs.readFileSync(file, "utf8"),
}));
const code = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const using = (pattern: RegExp): string[] =>
  all.filter((f) => pattern.test(code(f.text))).map((f) => f.file);

// An optional or asserted `.list` call on any receiver, or a plain one on a FilePort's usual names (other things have a `list`).
const LISTING_CALL =
  /\.list\s*(?:\?\.|!)\s*\(|\b(?:files?|fs|port|filePort)\??\.list\s*\(/;

describe("MUST 2: only the lock's store names its keys, and nothing can wipe them", () => {
  it("the record's and the marker's keys appear in one file", () => {
    expect(using(/stationbreak\.kidslock/)).toEqual([
      "packages/core/src/kids/lock/kidsLockStore.ts",
    ]);
  });
  it("no key listing, prefix delete, multi-remove or clear-all exists on a key-value store", () => {
    expect(
      using(
        /getAllKeys|multiRemove|multiGet|multiSet|AsyncStorage\.clear|clearStorage|removeDir|rmdir|readDir|listDir|readdir/,
      ),
    ).toEqual([]);
  });
  it("one directory listing exists, for the logos' own sweep", () => {
    // lineup/deviceLineups.ts lists `/data` for logo keys only; guide/logoStore.ts removes none but `stationbreak.logo.v1.*`.
    expect(using(/getEntries/)).toEqual(["app/src/platform/filePort.ts"]);
    expect(using(LISTING_CALL)).toEqual(["app/src/lineup/deviceLineups.ts"]);
  });
  it("the listing pattern sees an optional or asserted call on any receiver, and a plain one on a FilePort's usual names", () => {
    for (const line of [
      "deviceFiles.list?.(DATA_DIR)",
      "found.list?.(DATA_DIR)",
      "files?.list?.(DATA_DIR)",
      "found.list!(DATA_DIR)",
      "files?.list(DATA_DIR)",
      "port.list(DATA_DIR)",
    ]) {
      expect({ line, seen: LISTING_CALL.test(line) }).toEqual({
        line,
        seen: true,
      });
    }
    expect(LISTING_CALL.test("this.sources.list(required)")).toBe(false);
  });
  it("a file is removed only by the file port, and a key only by the call sites that name their own key", () => {
    // A file is removed through the file port only (`fs.removeFile` in filePort.ts), and the FilePort's `remove` is called by these files
    // and no others: each names its own paths (the session slots, the plain store's `.kv` files, the lock's `.ks0` / `.ks1` slots).
    expect(using(/\.removeFile\(/)).toEqual(["app/src/platform/filePort.ts"]);
    // The FilePort is imported (so its `remove` can be reached) by these files and no others; a new importer is a new place a file could
    // be removed, and fails here until it is reviewed.
    expect(using(/platform\/filePort"/).sort()).toEqual([
      "app/src/keystore/cryptoFileStore.ts",
      "app/src/keystore/cryptoFileTesting.ts",
      "app/src/keystore/debugProbe.ts",
      "app/src/keystore/index.ts",
      "app/src/keystore/keplerCryptoPorts.ts",
      "app/src/kids/kidsLockPlatform.ts",
      "app/src/kids/slottedFileStore.ts",
      // The stored lineup (#463): the same two-slot store over its own keys (`stationbreak.lineup.v1.*`), never the lock's.
      "app/src/lineup/deviceLineups.ts",
      "app/src/storage/deviceStore.ts",
      "app/src/storage/fileKeyValueStore.ts",
    ]);
    // ... and a `.remove(` on any receiver that is a FilePort (named `files`, `file`, `fs`, `port` or a `this.` field of those).
    expect(using(/\b(?:files?|fs|port|filePort)\.remove\(/).sort()).toEqual([
      "app/src/keystore/cryptoFileStore.ts",
      "app/src/kids/slottedFileStore.ts",
      "app/src/storage/fileKeyValueStore.ts",
    ]);
    const callers = all.flatMap((f) =>
      [...code(f.text).matchAll(/removeItem\(([^)]*)\)/g)].map(
        (m) => `${f.file}: ${(m[1] ?? "").trim()}`,
      ),
    );
    const others = callers.filter(
      (c) =>
        !c.startsWith("app/src/storage/") &&
        !c.startsWith("packages/core/src/kids/lock/"),
    );
    expect(others.sort()).toEqual([
      "app/src/channels/choicesStore.ts: key",
      // The guide's logos (`stationbreak.logo.v1.*` and their index).
      "app/src/guide/logoStore.ts: INDEX",
      "app/src/guide/logoStore.ts: PREFIX + oldest",
      "app/src/guide/logoStore.ts: key",
      "app/src/keystore/cryptoFileStore.ts: storageKey",
      "app/src/keystore/debugProbe.ts: PROBE_KEY",
      "app/src/keystore/index.ts: storageKey",
      "app/src/keystore/keystoreSessionStore.ts: storageKey",
      "app/src/keystore/keystoreSessionStore.ts: storageKey",
      "app/src/keystore/keystoreSessionStore.ts: storageKey",
      "app/src/keystore/keystoreSessionStore.ts: storageKey",
      "app/src/libraries/librarySelection.ts: LIBRARY_SELECTION_KEY",
      // The kept days' keys: the index, and a file of the family (lineup/dayKeeper.ts).
      "app/src/lineup/dayKeeper.ts: INDEX",
      "app/src/lineup/dayKeeper.ts: PREFIX + entry",
      "app/src/lineup/dayKeeper.ts: PREFIX + other",
      "app/src/lineup/dayKeeper.ts: key",
      // The stored lineup's own keys (#463): the file's, its aside slots and its upgrade copies, each built from `stationbreak.lineup.v1.`.
      "app/src/lineup/lineupFileStore.ts: `${key}.move`",
      "app/src/lineup/lineupFileStore.ts: `${key}.unreadable.${n}`",
      "app/src/lineup/lineupFileStore.ts: `${key}.v${from}-rules7`",
      "app/src/lineup/lineupFileStore.ts: `${key}.v${from}-to${to}`",
      "app/src/lineup/lineupFileStore.ts: key",
      "app/src/lineup/lineupFileStore.ts: key",
      // The kept library snapshot's one key (#463 step 3).
      "app/src/lineup/snapshotKeeper.ts: KEY",
    ]);
  });
  it("the lock's store is the only code that removes the marker, and it never removes the record", () => {
    const store = all.find(
      (f) => f.file === "packages/core/src/kids/lock/kidsLockStore.ts",
    );
    const removals = [
      ...code(store?.text ?? "").matchAll(/removeItem\(([^)]*)\)/g),
    ].map((m) => m[1]);
    expect(removals).toEqual(["ARMED_KEY"]);
  });
});

describe("MUST 8: no keystore sealing in v1", () => {
  it("the lock's code reads no keystore module and seals nothing", () => {
    const lock = all.filter(
      (f) =>
        f.file.startsWith("packages/core/src/kids/lock/") ||
        f.file.startsWith("app/src/kids/"),
    );
    expect(lock.length).toBeGreaterThan(5);
    for (const f of lock) {
      expect(code(f.text)).not.toMatch(
        /NativeKeystore|keystoreSessionStore|keystore\/index|TurboModuleRegistry|cryptoFileStore|encrypt\(|decrypt\(|seal\(/,
      );
      const imports = [...code(f.text).matchAll(/from "([^"]+)"/g)].map(
        (m) => m[1],
      );
      for (const i of imports) {
        if (i?.includes("keystore"))
          expect(i).toBe("../keystore/keplerCryptoPorts");
      }
    }
  });
});

describe("one runtime writes the lock files (design section 4.3 and 8)", () => {
  it("only the lock's own files import the platform wiring that can write them, and no headless or background entry does", () => {
    const importers = all
      .filter((f) =>
        /from "(?:\.\.?\/)+(?:kids\/)?kidsLockPlatform"|kids\/slottedFileStore"|\.\/slottedFileStore"/.test(
          code(f.text),
        ),
      )
      .map((f) => f.file);
    expect(importers).toContain("app/src/kids/kidsLockPlatform.ts");
    // Outside app/src/kids only the app's root wires it (`App.tsx`: the one shared lock, read once for the live screen and the screens the lock
    // switches off); the PIN pad's UI slice is added to this list when it lands, and a headless runtime is never on it (it only reads the stored
    // record).
    // `lineup/deviceLineups.ts` wires the same store for the stored lineup (#463): its own keys, the same two slots, no lock key.
    expect(importers.filter((f) => !f.startsWith("app/src/kids/"))).toEqual([
      "app/src/App.tsx",
      "app/src/lineup/deviceLineups.ts",
    ]);
    for (const f of importers)
      expect(f).not.toMatch(/headless|background|service/i);
  });
});

describe("MUST 11: no debug dump, export or diagnostic lists the stored keys", () => {
  it("nothing in the app reads the kv directory, and the debug traces name no lock key", () => {
    expect(using(/\.kv["'`]/)).toEqual([
      "app/src/storage/fileKeyValueStore.ts",
    ]);
    for (const f of all.filter((x) => /debug|trace/i.test(x.file))) {
      // No lock API in a debug or trace file (createKidsLock, kidsLockKeyValueStore, PinKidsLock, keyValueKidsLockStore, the kidsLockPlatform import),
      // and none of the keys, slot names or stores behind it (the debug PBKDF2 probe takes its derive path from pbkdfPort.ts, which has no such word).
      expect(code(f.text)).not.toMatch(/kidslock/i);
      expect(code(f.text)).not.toMatch(
        /\bRECORD_KEY\b|\bARMED_KEY\b|slottedFile|\.ks[01]\b/i,
      );
      // The file port is out of reach of a debug file too, except the session store's own probe (keystore/debugProbe.ts), which reads and writes
      // only its probe-only file `probe-iv` (its own test pins that it never names the session's keys or slots).
      if (f.file !== "app/src/keystore/debugProbe.ts") {
        expect(code(f.text)).not.toMatch(/filePort/i);
      }
    }
  });
});
