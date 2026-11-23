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

// Guard for issue #222. The app persists no lineup and never creates a custom channel, so nothing it stores can sit in
// the number range that was the Kids band before catalog 8 (34 to 99). CatalogRenumbering (the reference's move of
// installed lineups onto the young-band numbers; the old Kids band 1 to 99 is Kids, Family and Teen now) is ported
// (packages/core/src/engine/lineup/catalogRenumbering.ts, run by the planner's refresh), but creating a custom channel or
// storing a lineup is still not allowed: it needs the custom channel builder (#90) and the persistence decision (#232),
// each with its own review. This test fails the moment the app starts to create or store one, so that is not done by
// accident; the PR that does it lifts the matching check on purpose.
//
// WHAT IT DOES NOT SEE: it reads the app's own text only. The planner can make a custom channel with no banned name
// anywhere in the app (a starter whose recipe left the catalog is turned custom by `lineupPlanner.refreshedChannel`); that
// path is covered in the engine, where the channel lands on the PG ceiling (catalogRenumbering.test.ts), not here. It is a
// tripwire against accidents, not a barrier.
const WHY =
  "Custom channels and stored lineups are not allowed yet: they need the channel builder (#90) and the persistence decision (#232); CatalogRenumbering is ported (issue #222).";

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

describe("custom channels (issue #222)", () => {
  // addCustomEdit, replaceCustomEdit and the edit kinds, whatever the suffix: `\baddCustom\b` would miss the factory.
  it("nothing in the app creates or replaces a custom channel", () => {
    const banned = /\baddCustom\w*|\breplaceCustom\w*|\bcustomSource\b/;
    expect({
      offenders: filesMatching(appSources(), banned),
      why: WHY,
    }).toEqual({ offenders: [], why: WHY });
  });

  // A custom channel's kind written out, in any form: a `"custom"` or `'custom'` literal anywhere. guide/channelBox.ts names it
  // only to describe a row it is given (a UI file that shows the kind of an existing channel, and builds none), so it is the
  // one allowed place; any other file is new.
  it("the custom kind appears only where a row is described", () => {
    expect({
      offenders: filesMatching(appSources(), /["']custom["']/),
      why: WHY,
    }).toEqual({ offenders: ["guide/channelBox.ts"], why: WHY });
  });

  // The persisted set stays exactly the known stores: the session (the keystore's store; the crypto-file backend writes files,
  // not the key-value store), the device id, the channel choices and the track choices (and the store wrapper they share).
  // A new write, by any call that writes a value (`setItem`, `multiSet`, `mergeItem`), is a new place a lineup or a channel
  // could be stored. deviceStore.ts exposes only its narrow wrapper (getItem, setItem, removeItem), and a test pins that.
  it("nothing but the known stores writes to storage", () => {
    const known = [
      "channels/choicesStore.ts",
      "keystore/keystoreSessionStore.ts",
      "session/deviceIdStore.ts",
      "storage/deviceStore.ts",
      "tracks/deviceTrackChoiceStore.ts",
    ];
    expect({
      writers: filesMatching(appSources(), /\b(setItem|multiSet|mergeItem)\b/),
      why: WHY,
    }).toEqual({ writers: known, why: WHY });
  });

  // The wrapper the storage pin relies on: a type-level check, so it can neither pass nor fail vacuously. `KeyValueStore` has
  // exactly these three methods; a fourth one (`multiSet`, `mergeItem`, `clear`) makes the record below fail to compile (a
  // missing property), and a removed one an excess-property error.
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
      path.join(__dirname, "storage", "deviceStore.ts"),
      "utf8",
    );
    expect(text).toContain("export interface KeyValueStore");
  });
});
