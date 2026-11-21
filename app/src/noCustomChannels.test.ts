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
describe("custom channels (issue #222)", () => {
  it("nothing in the app creates a custom channel", () => {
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
    const banned = /\baddCustom\b|\bcustomSource\b/;
    const offenders = files
      .filter((file) => banned.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(__dirname, file));
    expect({
      offenders,
      why: "Custom channels and stored lineups need CatalogRenumbering first (issue #222).",
    }).toEqual({
      offenders: [],
      why: "Custom channels and stored lineups need CatalogRenumbering first (issue #222).",
    });
  });
});
