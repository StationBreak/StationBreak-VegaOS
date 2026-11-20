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
  "packages/core/src/model/storedSessionCodec.ts",
  "packages/jellyfin/src/authHeader.ts",
  "packages/jellyfin/src/quickConnect.ts",
  "packages/jellyfin/src/wire.ts",
];

// The app's own source folders and top-level files (vendored and type-only code excluded), and both packages.
const ROOTS = [
  "packages/core/src",
  "packages/jellyfin/src",
  ...[
    "channels",
    "data",
    "guide",
    "keystore",
    "live",
    "session",
    "signin",
    "storage",
    "tracks",
  ].map((d) => `app/src/${d}`),
];

function sources(): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "__tests__") walk(full);
      } else if (
        /\.(ts|tsx)$/.test(entry.name) &&
        !/\.test\.tsx?$/.test(entry.name)
      ) {
        out.push(full);
      }
    }
  };
  ROOTS.forEach((root) => walk(path.join(REPO, root)));
  for (const entry of fs.readdirSync(__dirname, { withFileTypes: true })) {
    if (
      !entry.isDirectory() &&
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\./.test(entry.name)
    ) {
      out.push(path.join(__dirname, entry.name));
    }
  }
  return out;
}

it("only the request code and the stored-session codec call .reveal()", () => {
  const files = sources();
  expect(files.length).toBeGreaterThan(100);
  const callers = files
    .filter((file) =>
      fs
        .readFileSync(file, "utf8")
        .split("\n")
        .some(
          (line) =>
            !/^\s*(\/\/|\*|\/\*)/.test(line) && /\.reveal\(\)/.test(line),
        ),
    )
    .map((file) => path.relative(REPO, file))
    .sort();
  expect(callers).toEqual(ALLOWED);
});
