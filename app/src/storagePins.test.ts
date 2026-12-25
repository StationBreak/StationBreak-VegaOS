// This file is a module (it exports nothing, but the empty export keeps `__dirname` below out of the global scope).
import type { KeyValueStore } from "./storage/deviceStore";

export {};

// Node's `fs` and `path` are used through `requireActual`, so the app's type-check does not pull in Node's globals.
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

// The app stores a fixed set of things. The planned lineup is one file, `lineup/lineupFileStore.ts`, under one key family,
// `stationbreak.lineup.v1.` (owner decision #232: stored as Fire does, with the viewer's marks), and it holds the viewer's own
// channels too. This test fails the moment the app starts to store something somewhere else, so that is not done by accident;
// the PR that does it changes the matching list on purpose. It reads the app's own text only: a tripwire, not a barrier.
const WHY =
  "The app stores only the known things under the known keys: the lineup only by lineup/lineupFileStore.ts (#232, #463) and its built days by lineup/dayKeeper.ts.";

// The app's own source (ts, tsx, js and jsx): no tests, no vendored code, no type declarations.
function appSources(): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "vendor" && entry.name !== "node_modules") {
          walk(full);
        }
      } else if (
        /\.(ts|tsx|js|jsx)$/.test(entry.name) &&
        !/\.test\./.test(entry.name) &&
        !/\.d\.ts$/.test(entry.name)
      ) {
        files.push(full);
      }
    }
  };
  walk(__dirname);
  expect(files.length).toBeGreaterThan(60);
  return files;
}

function filesMatching(files: readonly string[], pattern: RegExp): string[] {
  return files
    .filter((file) => pattern.test(fs.readFileSync(file, "utf8")))
    .map((file) => path.relative(__dirname, file))
    .sort();
}

describe("what the app stores", () => {
  // The persisted set stays exactly the known stores: the session (the keystore's store; the crypto-file backend writes
  // files, not the key-value store), the device id, the channel choices, the track choices, the last channel and the stored
  // lineup (lineup/lineupFileStore.ts, #463) (and the store wrapper they share). A new write, by any call that writes a value (`setItem`, `multiSet`, `mergeItem`), is a new
  // place a lineup or a channel could be stored. deviceStore.ts exposes only its narrow wrapper (getItem, setItem,
  // removeItem), and a test pins that.
  it("nothing but the known stores writes to storage", () => {
    const known = [
      "channels/choicesStore.ts",
      // The guide's logos on disk (Fire's `FileLogoStore`): pictures and their index, no channel.
      "guide/logoStore.ts",
      "keystore/debugProbe.ts",
      "keystore/keystoreSessionStore.ts",
      // The Kids Mode lock's own two-slot file store and its no-file-system stand-in: reviewed, they keep the lock record only.
      "kids/kidsLockPlatform.ts",
      "kids/slottedFileStore.ts",
      "layout/channelChange.ts",
      "layout/guideTheme.ts",
      "layout/screenFit.ts",
      "libraries/librarySelection.ts",
      // The built days kept beside them (Fire's `FileDayStore`): one key family, an index and a file per set of cut-offs.
      "lineup/dayKeeper.ts",
      "lineup/lineupFileStore.ts",
      // Today's days repaired for a removed library (Fire's `repairs` in its lineup file): one key.
      "lineup/repairKeeper.ts",
      // The library snapshot kept between starts (#463 step 3): one file, one key.
      "lineup/snapshotKeeper.ts",
      "live/lastChannel.ts",
      "session/deviceIdStore.ts",
      "storage/deviceStore.ts",
      "storage/fileKeyValueStore.ts",
      "storage/keyValueStore.ts",
      "storage/serverSetting.ts",
      "tracks/deviceTrackChoiceStore.ts",
    ];
    expect({
      writers: filesMatching(appSources(), /\b(setItem|multiSet|mergeItem)\b/),
      why: WHY,
    }).toEqual({ writers: known, why: WHY });
  });

  // Who may name the device's plain store (the file-or-AsyncStorage store holds no secret: that is only as true as this list).
  // A new caller is a new place something could be put there, and fails here until it is reviewed.
  it("only the known callers name the device store", () => {
    expect({
      callers: filesMatching(appSources(), /\bDEVICE_STORE\b/),
      why: WHY,
    }).toEqual({
      callers: [
        "channels/choicesStore.ts",
        "composition.ts",
        "storage/deviceStore.ts",
        "tracks/deviceTrackChoiceStore.ts",
      ],
      why: WHY,
    });
  });

  // The KEYS the known stores write under are pinned too: a known store that starts writing a lineup under a new key trips this.
  // Every string literal that starts a StationBreak storage key, by file. A new one is a new place something is kept.
  it("the known stores write only under the known keys", () => {
    const keys: string[] = [];
    for (const file of appSources()) {
      const text = fs.readFileSync(file, "utf8");
      for (const match of text.matchAll(
        /["'`](stationbreak\.[A-Za-z0-9_.-]*)/g,
      )) {
        keys.push(`${path.relative(__dirname, file)} ${match[1]}`);
      }
    }
    expect({ keys: keys.sort(), why: WHY }).toEqual({
      keys: [
        "channels/choicesStore.ts stationbreak.channels.v1.",
        "guide/logoStore.ts stationbreak.logo.v1.",
        "guide/logoStore.ts stationbreak.logos.v1",
        "keystore/blobCodec.ts stationbreak.secret.3f3af1ecebbd1410ab417ec0d27bbfcb5d340e177ae159b59fc8626c2dfd9175",
        "layout/channelChange.ts stationbreak.channelchange.v1",
        "layout/guideTheme.ts stationbreak.guidetheme.v1",
        "layout/screenFit.ts stationbreak.screenfit.v1",
        "libraries/librarySelection.ts stationbreak.libraries.v1",
        "lineup/dayKeeper.ts stationbreak.days.v1.",
        "lineup/lineupFileStore.ts stationbreak.lineup.v1.",
        "lineup/repairKeeper.ts stationbreak.repairs.v1",
        "lineup/snapshotKeeper.ts stationbreak.snapshot.v1",
        "live/lastChannelCodec.ts stationbreak.lastchannel.v1.",
        "session/deviceIdStore.ts stationbreak.device_id",
        "storage/serverSetting.ts stationbreak.server.v1",
        "tracks/deviceTrackChoiceStore.ts stationbreak.tracks.v1.",
      ],
      why: WHY,
    });
  });

  // The wrapper the storage pin relies on: a type-level check. `KeyValueStore` has exactly these three methods; a fourth one
  // (`multiSet`, `mergeItem`, `clear`) makes the record below fail to compile (a missing property), and a removed one an
  // excess-property error. NOTE: Jest strips types (Babel), so the guarantee comes from the app's `npm run typecheck`, which CI
  // runs, and not from this test run; what this test checks at run time is only the method names the record lists and that the
  // interface is still declared.
  it("the device store's wrapper type exposes only getItem, setItem and removeItem", () => {
    const methods: Record<keyof KeyValueStore, true> = {
      getItem: true,
      setItem: true,
      removeItem: true,
    };
    expect(Object.keys(methods).sort()).toEqual([
      "getItem",
      "removeItem",
      "setItem",
    ]);
    // And the source still declares the interface (the check above is about this one).
    const text = fs.readFileSync(
      path.join(__dirname, "storage", "keyValueStore.ts"),
      "utf8",
    );
    expect(text).toContain("export interface KeyValueStore");
  });
});
