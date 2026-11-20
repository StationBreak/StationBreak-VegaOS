// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Where a secret's raw value may be read (issue #60, docs/design/secret-store.md §3): `.reveal()` is called only by the
// Jellyfin request code (the header, the Quick Connect body and query) and by core's `encodeStoredSession`, the single
// place that reads the token to seal it. Everything else passes the secret types along unread.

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

const REPO = path.join(__dirname, "..", "..");

const ALLOWED = [
  // The definitions of `reveal()` on the secret types.
  "packages/core/src/model/secrets.ts",
  "packages/core/src/model/storedSessionCodec.ts",
  "packages/jellyfin/src/authHeader.ts",
  "packages/jellyfin/src/quickConnect.ts",
  "packages/jellyfin/src/wire.ts",
];

// Not scanned: type-only declarations, and the leftover `app/src/secrets/` folder, which is excluded by name and never
// opened (it is not part of the source tree; the owner removes it).
const SKIPPED_APP_DIRS = new Set(["types", "secrets"]);

// A call or a definition (`reveal(`), or a computed access (`["reveal"]`, `['reveal']`).
const REVEAL = /reveal\s*\(|\[\s*["']reveal/;

function sources(): string[] {
  const out: string[] = [];
  const walk = (dir: string, skip: ReadonlySet<string>): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "__tests__" && !skip.has(entry.name)) {
          walk(full, new Set());
        }
      } else if (
        /\.(ts|tsx)$/.test(entry.name) &&
        !/\.test\.tsx?$/.test(entry.name)
      ) {
        out.push(full);
      }
    }
  };
  walk(path.join(REPO, "packages", "core", "src"), new Set());
  walk(path.join(REPO, "packages", "jellyfin", "src"), new Set());
  walk(__dirname, SKIPPED_APP_DIRS);
  return out;
}

it("only the request code and the stored-session codec read a secret's raw value", () => {
  const files = sources();
  expect(files.length).toBeGreaterThan(100);
  const callers = files
    .filter((file) =>
      fs
        .readFileSync(file, "utf8")
        .split("\n")
        .some((line) => !/^\s*(\/\/|\*|\/\*)/.test(line) && REVEAL.test(line)),
    )
    .map((file) => path.relative(REPO, file))
    .sort();
  expect(callers).toEqual(ALLOWED);
});
