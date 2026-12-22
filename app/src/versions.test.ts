// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// ONE VERSION. The app says what it is in three places: the Vega manifest's [package] `version` (what the store and the stick show), package.json's
// `version` (with the lockfile's two copies of it), and `APP_VERSION` (what the Jellyfin client reports to the server). They had drifted (0.1.0,
// 0.0.1, 0.0.1); this pins them to each other. A release changes all of them in one commit. The manifest's `build-number` is separate: it
// only has to be a whole number of at least 1 and goes up with every store upload (https://developer.amazon.com/docs/vega/2.0/manifest-package).

import { APP_VERSION } from "./session/client";

export {};
declare const __dirname: string;
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");
const path = jest.requireActual<{ join(...parts: string[]): string }>("path");
const toml = jest.requireActual<{
  parse(text: string): Record<string, unknown>;
}>("toml");

const appRoot = path.join(__dirname, "..");
const repoVersion = fs
  .readFileSync(path.join(appRoot, "..", "version.txt"), "utf8")
  .trim();
const read = (file: string) =>
  fs.readFileSync(path.join(appRoot, file), "utf8");
const manifest = toml.parse(read("manifest.toml")) as {
  package: { version: string; "build-number": number };
};
const pkg = JSON.parse(read("package.json")) as { version: string };
const lock = JSON.parse(read("package-lock.json")) as {
  version: string;
  packages: Record<string, { version?: string }>;
};

describe("the app's version", () => {
  it("is one version in the manifest, package.json, its lockfile and the client identity", () => {
    const v = manifest.package.version;
    expect(v).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.version).toBe(v);
    expect(lock.version).toBe(v);
    expect(lock.packages[""].version).toBe(v);
    expect(APP_VERSION).toBe(v);
    // version.txt is main's version: the bump workflow raises it and the copies together.
    expect(repoVersion).toBe(v);
  });

  it("has a build number that is a whole number of at least 1", () => {
    const n = manifest.package["build-number"];
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(1);
  });
});
