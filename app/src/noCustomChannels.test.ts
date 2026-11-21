// This file is a module (it exports nothing, but the empty export keeps `__dirname` below out of the global scope).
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
// the number range that was the Kids band before catalog 8 (34 to 99). A custom channel or a stored lineup first needs
// CatalogRenumbering (the reference's move of installed lineups onto the young-band numbers; the old Kids band 1 to 99
// is Kids, Family and Teen now). This test fails the moment the app starts to create or store one, so that step is not
// skipped by accident.
const WHY =
  "Custom channels and stored lineups need CatalogRenumbering first (issue #222).";

// The app's own source: no tests, no vendored code, no type declarations.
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
        /\.(ts|tsx)$/.test(entry.name) &&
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

  // A custom channel's kind written out. guide/channelBox.ts names it only to describe a row it is given (a UI file that
  // shows the kind of an existing channel, and builds none), so it is the one allowed place; any other file is new.
  it("the custom kind appears only where a row is described", () => {
    expect({
      offenders: filesMatching(appSources(), /kind:\s*["']custom["']/),
      why: WHY,
    }).toEqual({ offenders: ["guide/channelBox.ts"], why: WHY });
  });

  // The persisted set stays exactly the known stores: the session (keystore), the device id, the channel choices and the
  // track choices (and the store wrapper they share). A new write is a new place a lineup or a channel could be stored.
  it("nothing but the known stores writes to storage", () => {
    const known = [
      "channels/choicesStore.ts",
      "keystore/keystoreSessionStore.ts",
      "session/deviceIdStore.ts",
      "storage/deviceStore.ts",
      "tracks/deviceTrackChoiceStore.ts",
    ];
    expect({
      writers: filesMatching(appSources(), /\bsetItem\b/),
      why: WHY,
    }).toEqual({ writers: known, why: WHY });
  });
});
