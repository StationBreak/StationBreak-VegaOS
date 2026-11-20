// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The packaging tripwires for app/vendor/stationbreak-keystore.tgz (docs/design/secret-store.md §5, docs/native-keystore.md).
// CI has no Vega SDK, so the tarball is built on a workstation and checked in; these tests prove, with no SDK, that it
// matches the source in this commit and carries nothing it should not.
//
// - Tarball absent AND not referenced anywhere: the packaging checks are skipped (one test says so).
// - Tarball present, or referenced by package.json or the lock: every check runs and any mismatch FAILS.
// The hash proves the source is fresh, not where the binary came from (docs/native-keystore.md).

import { KEYSTORE_CONTRACT_VERSION } from "./keystoreContract";

declare const __dirname: string;
/** Node's Buffer, as far as these tests use it (the app's type-check does not pull in Node's globals). */
interface Bytes {
  toString(encoding: "utf8" | "base64" | "latin1"): string;
}
interface Json {
  [key: string]: unknown;
}
interface Vendor {
  TARBALL_NAME: string;
  expectedLibraries(): string[];
  listTarball(tarball: string): string[];
  readFromTarball(tarball: string, entry: string): Bytes;
  sourceSha256(repoRoot: string, files?: string[]): string;
  trackedSourceFiles(repoRoot: string): string[];
  vendorSums(tarball: string): string;
  archiveAttributeFiles(repoRoot: string): string[];
}
interface FileSystem {
  existsSync(file: string): boolean;
  mkdirSync(dir: string, o: { recursive: true }): void;
  mkdtempSync(prefix: string): string;
  readFileSync(file: string): Bytes;
  readFileSync(file: string, encoding: "utf8"): string;
  rmSync(path: string, o: { recursive: true; force: true }): void;
  statSync(file: string): { size: number };
  writeFileSync(file: string, data: string): void;
}
const fs = jest.requireActual<FileSystem>("fs");
const path = jest.requireActual<{
  dirname(p: string): string;
  join(...parts: string[]): string;
}>("path");
const os = jest.requireActual<{ tmpdir(): string }>("os");
const crypto = jest.requireActual<{
  createHash(algorithm: string): {
    update(data: Bytes): { digest(encoding: "base64"): string };
  };
}>("crypto");

const REPO = path.join(__dirname, "..", "..", "..");
const APP = path.join(REPO, "app");
const VENDOR = path.join(APP, "vendor");
const vendor = jest.requireActual<Vendor>(
  path.join(REPO, "scripts", "keystoreVendor.js"),
);
const TARBALL = path.join(VENDOR, vendor.TARBALL_NAME);
const SUMS = path.join(VENDOR, "stationbreak-keystore.sha256");
const DEPENDENCY = "@stationbreak/keystore";
const REFERENCE = `file:vendor/${vendor.TARBALL_NAME}`;
const BUDGET_BYTES = 3 * 1024 * 1024;
const NATIVE = path.join(REPO, "native", "keystore");
/** What scripts/pack-keystore.sh writes as dist/index.js. */
const INDEX_STUB = "module.exports = {};\n";

/** Every file the tarball may hold: the six .so, and the package files. Nothing else. */
const ALLOWED_ENTRIES = [
  ...vendor.expectedLibraries(),
  "package/BUILD.json",
  "package/dist/index.js",
  "package/dist/kepler/tm-manifest.json",
  "package/package.json",
  "package/react-native.config.js",
];

function readJson(file: string): Json {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Json;
}

const appPackage = readJson(path.join(APP, "package.json"));
const lock = readJson(path.join(APP, "package-lock.json"));
const lockPackages = lock.packages as Record<string, Json>;
const lockEntry = lockPackages[`node_modules/${DEPENDENCY}`];
const lockRoot = lockPackages[""];

const present = fs.existsSync(TARBALL);
const referenced =
  (appPackage.dependencies as Record<string, string>)[DEPENDENCY] !==
    undefined ||
  lockEntry !== undefined ||
  (lockRoot.dependencies as Record<string, string>)[DEPENDENCY] !== undefined;

describe("source hash", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-hash-"));
    fs.mkdirSync(path.join(dir, "native"), { recursive: true });
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const write = (name: string, text: string): void =>
    fs.writeFileSync(path.join(dir, name), text);

  it("does not depend on line endings", () => {
    write("native/a.cpp", "one\r\ntwo\r\n");
    const crlf = vendor.sourceSha256(dir, ["native/a.cpp"]);
    write("native/a.cpp", "one\ntwo\n");
    expect(vendor.sourceSha256(dir, ["native/a.cpp"])).toBe(crlf);
  });

  it("depends on content, on the path, and not on the order given", () => {
    write("native/a.cpp", "a");
    write("native/b.cpp", "b");
    const both = vendor.sourceSha256(dir, ["native/a.cpp", "native/b.cpp"]);
    expect(vendor.sourceSha256(dir, ["native/b.cpp", "native/a.cpp"])).toBe(
      both,
    );
    write("native/b.cpp", "c");
    expect(vendor.sourceSha256(dir, ["native/a.cpp", "native/b.cpp"])).not.toBe(
      both,
    );
    write("native/b.cpp", "b");
    fs.writeFileSync(path.join(dir, "native/c.cpp"), "a");
    expect(vendor.sourceSha256(dir, ["native/c.cpp", "native/b.cpp"])).not.toBe(
      both,
    );
  });

  it("has no tracked source file that git archive would drop or rewrite", () => {
    expect(vendor.archiveAttributeFiles(REPO)).toEqual([]);
  });

  it("covers the git-tracked native module, the contract file and the pack script", () => {
    const files = vendor.trackedSourceFiles(REPO);
    expect(files).toContain("native/keystore/CMakeLists.txt");
    expect(files).toContain(
      "native/keystore/kepler/turbo-modules/StationBreakKeystore.cpp",
    );
    expect(files).toContain("app/src/keystore/keystoreContract.ts");
    expect(files).toContain("scripts/pack-keystore.sh");
    expect(files).toEqual([...files].sort());
  });
});

(present || referenced ? describe : describe.skip)("vendored tarball", () => {
  const tgzText = (entry: string): string =>
    vendor.readFromTarball(TARBALL, entry).toString("utf8");

  it("exists whenever anything refers to it, and is referenced when it exists", () => {
    expect(present).toBe(true);
    expect(
      (appPackage.dependencies as Record<string, string>)[DEPENDENCY],
    ).toBe(REFERENCE);
    expect(lockRoot.dependencies as Record<string, string>).toHaveProperty(
      [DEPENDENCY],
      REFERENCE,
    );
    expect(lockEntry.resolved).toBe(REFERENCE);
  });

  it("is within the 3 MB budget", () => {
    expect(fs.statSync(TARBALL).size).toBeLessThanOrEqual(BUDGET_BYTES);
  });

  it("holds the .so for each of the three arches, in Debug and Release", () => {
    const listed = vendor.listTarball(TARBALL);
    for (const entry of vendor.expectedLibraries()) {
      expect(listed).toContain(entry);
    }
    expect(vendor.expectedLibraries()).toHaveLength(6);
  });

  it("holds exactly the allowed files: no extra file, no extra .so, no root binding.gyp", () => {
    const listed = vendor.listTarball(TARBALL);
    expect([...listed].sort()).toEqual([...ALLOWED_ENTRIES].sort());
    expect(listed).not.toContain("package/binding.gyp");
  });

  it("ships the package.json and react-native.config.js of native/keystore, and the stub index.js", () => {
    for (const file of ["package.json", "react-native.config.js"]) {
      expect(tgzText(`package/${file}`)).toBe(
        fs.readFileSync(path.join(NATIVE, file), "utf8"),
      );
    }
    expect(tgzText("package/dist/index.js")).toBe(INDEX_STUB);
    // The pack script writes that same stub.
    expect(
      fs.readFileSync(path.join(REPO, "scripts", "pack-keystore.sh"), "utf8"),
    ).toContain(`printf 'module.exports = {};\\n' > "$module/dist/index.js"`);
    const manifest = JSON.parse(
      tgzText("package/dist/kepler/tm-manifest.json"),
    ) as {
      fileSets: {
        native: { arch: string; variant: string; directoryPath: string }[];
      };
    };
    expect(
      manifest.fileSets.native.map((set) => set.directoryPath).sort(),
    ).toEqual(
      vendor
        .expectedLibraries()
        .map((entry) => entry.split("/")[3])
        .sort(),
    );
  });

  it("has no build-machine path (/home/, /Users/) inside any .so", () => {
    for (const entry of vendor.expectedLibraries()) {
      const text = vendor.readFromTarball(TARBALL, entry).toString("latin1");
      expect(text).not.toContain("/home/");
      expect(text).not.toContain("/Users/");
    }
  });

  it("has a package.json with no install scripts, bin or dependencies", () => {
    const manifest = JSON.parse(tgzText("package/package.json")) as Json;
    const scripts = (manifest.scripts ?? {}) as Record<string, string>;
    for (const script of ["preinstall", "install", "postinstall", "prepare"]) {
      expect(scripts).not.toHaveProperty([script]);
    }
    for (const field of ["bin", "dependencies", "optionalDependencies"]) {
      expect(manifest).not.toHaveProperty([field]);
    }
    expect(manifest.name).toBe(DEPENDENCY);
  });

  it("has a BUILD.json for this source and this contract", () => {
    const build = JSON.parse(tgzText("package/BUILD.json")) as Json;
    expect(Object.keys(build).sort()).toEqual([
      "builder",
      "contractVersion",
      "sdkVersion",
      "sourceSha256",
    ]);
    expect(typeof build.sdkVersion).toBe("string");
    expect(build.sdkVersion).not.toBe("");
    expect(typeof build.builder).toBe("string");
    expect(build.builder).not.toBe("");
    expect(build.contractVersion).toBe(KEYSTORE_CONTRACT_VERSION);
    // The source in this commit is the source the binary was built from: rebuild with scripts/pack-keystore.sh
    // after any change under native/keystore or to keystoreContract.ts.
    expect(build.sourceSha256).toBe(vendor.sourceSha256(REPO));
  });

  it("is the one the lock records: integrity is the tarball's sha512", () => {
    const sha512 = crypto
      .createHash("sha512")
      .update(fs.readFileSync(TARBALL))
      .digest("base64");
    expect(lockEntry.integrity).toBe(`sha512-${sha512}`);
  });

  it("matches the committed sha256 file (the tarball and each .so)", () => {
    expect(fs.existsSync(SUMS)).toBe(true);
    expect(fs.readFileSync(SUMS, "utf8")).toBe(vendor.vendorSums(TARBALL));
  });

  it("is what is installed, when it is installed: every file equal to the tarball's", () => {
    const installed = path.join(APP, "node_modules", DEPENDENCY);
    if (!fs.existsSync(path.join(installed, "package.json"))) return;
    for (const entry of ALLOWED_ENTRIES) {
      const file = path.join(installed, entry.slice("package/".length));
      expect(fs.existsSync(file)).toBe(true);
      expect(fs.readFileSync(file).toString("base64")).toBe(
        vendor.readFromTarball(TARBALL, entry).toString("base64"),
      );
    }
  });
});

if (!present && !referenced) {
  describe("vendored tarball", () => {
    it("is not built yet: packaging checks skipped (scripts/pack-keystore.sh, docs/native-keystore.md)", () => {
      expect(present).toBe(false);
    });
  });
}
