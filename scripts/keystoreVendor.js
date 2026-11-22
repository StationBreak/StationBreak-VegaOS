// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
//
// The facts and hashes behind app/vendor/stationbreak-keystore.tgz (docs/native-keystore.md). One copy, used by
// scripts/pack-keystore.sh (through the command line below) and by the app's Jest tests
// (app/src/keystore/nativePackaging.test.ts), so the two cannot disagree. Plain CommonJS: it runs under Node with no
// install.
"use strict";

const { createHash } = require("crypto");
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

/** What `sourceSha256` covers: the native module, the TS contract it must match, and the script that builds it. */
const SOURCE_PATHS = [
  "native/keystore",
  "app/src/keystore/keystoreContract.ts",
  "scripts/pack-keystore.sh",
];

/** The tarball's stable name, its sums file, and the size budget (3 MB). */
const TARBALL_NAME = "stationbreak-keystore.tgz";
const SUMS_NAME = "stationbreak-keystore.sha256";
const BUDGET_BYTES = 3 * 1024 * 1024;

/** What the pack script writes as dist/index.js: the package has no JS of its own, but `main` needs a file. */
const INDEX_STUB = "module.exports = {};\n";

const LIB_NAME = "libStationBreakKeystore.so";
const ARCHES = ["aarch64", "armv7", "x86_64"];
const VARIANTS = ["debug", "release"];

/** The `.so` entries the tarball must hold: each arch, Debug and Release. */
function expectedLibraries() {
  return ARCHES.flatMap((arch) =>
    VARIANTS.map(
      (variant) => `package/dist/kepler/${arch}-${variant}/lib/${LIB_NAME}`,
    ),
  );
}

/** Every file the tarball may hold, and nothing else. */
const ALLOWED_ENTRIES = [
  ...expectedLibraries(),
  "package/BUILD.json",
  "package/dist/index.js",
  "package/dist/kepler/tm-manifest.json",
  "package/package.json",
  "package/react-native.config.js",
];

/** The contract version in app/src/keystore/keystoreContract.ts (BUILD.json records it). */
function contractVersion(repoRoot) {
  const text = fs.readFileSync(
    path.join(repoRoot, "app/src/keystore/keystoreContract.ts"),
    "utf8",
  );
  const found = /^export const KEYSTORE_CONTRACT_VERSION = (\d+);$/m.exec(text);
  if (!found) throw new Error("cannot read the contract version");
  return Number(found[1]);
}

/** The git-tracked files `sourceSha256` covers, as repo-relative paths, sorted bytewise. */
function trackedSourceFiles(repoRoot) {
  const listed = execFileSync(
    "git",
    ["ls-files", "-z", "--", ...SOURCE_PATHS],
    { cwd: repoRoot },
  );
  return listed
    .toString("utf8")
    .split("\0")
    .filter((name) => name !== "")
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

/**
 * The tracked source files that carry an `export-ignore` or `export-subst` attribute. `git archive` (which the pack
 * script builds from) would drop or rewrite them, so the binary would not be of the source the hash covers.
 */
function archiveAttributeFiles(repoRoot, files = trackedSourceFiles(repoRoot)) {
  if (files.length === 0) return [];
  const out = execFileSync(
    "git",
    ["check-attr", "-z", "export-ignore", "export-subst", "--", ...files],
    { cwd: repoRoot },
  )
    .toString("utf8")
    .split("\0");
  const offending = new Set();
  for (let i = 0; i + 2 < out.length; i += 3) {
    if (out[i + 2] !== "unspecified") offending.add(out[i]);
  }
  return [...offending];
}

/** A file's bytes with CRLF turned into LF, so a Windows checkout hashes the same. Other bytes are untouched. */
function lfNormalised(bytes) {
  return Buffer.from(bytes.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
}

/**
 * SHA-256 over the files (repo-relative, sorted bytewise), each as `path\0` followed by its content with LF line
 * endings. The hash proves the source is the committed source, not where the binary was built.
 */
function sourceSha256(repoRoot, files = trackedSourceFiles(repoRoot)) {
  const hash = createHash("sha256");
  const sorted = [...files].sort((a, b) =>
    Buffer.compare(Buffer.from(a), Buffer.from(b)),
  );
  for (const file of sorted) {
    hash.update(`${file}\0`);
    hash.update(lfNormalised(fs.readFileSync(path.join(repoRoot, file))));
  }
  return hash.digest("hex");
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** One file out of the tarball, by its path inside it. Needs `tar` (GNU or BSD). */
function readFromTarball(tarball, entry) {
  return execFileSync("tar", ["-xzOf", tarball, entry], {
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** The paths inside the tarball. */
function listTarball(tarball) {
  return execFileSync("tar", ["-tzf", tarball], { maxBuffer: 64 * 1024 * 1024 })
    .toString("utf8")
    .split("\n")
    .filter((name) => name !== "");
}

/** The files the sums file pins, by their path inside the tarball: each `.so` and `tm-manifest.json`. */
function pinnedEntries() {
  return [...expectedLibraries(), "package/dist/kepler/tm-manifest.json"];
}

/**
 * The text of app/vendor/stationbreak-keystore.sha256: `sha256sum` lines for each `.so` and for `tm-manifest.json`
 * inside the tarball (by its path inside it). There is no line for the tarball itself: the lock's integrity pins it,
 * and BUILD.json (which carries the builder label) differs by machine while the binaries do not.
 */
function vendorSums(tarball) {
  const lines = pinnedEntries().map(
    (entry) => `${sha256(readFromTarball(tarball, entry))}  ${entry}`,
  );
  return `${lines.join("\n")}\n`;
}

module.exports = {
  ALLOWED_ENTRIES,
  BUDGET_BYTES,
  INDEX_STUB,
  SUMS_NAME,
  TARBALL_NAME,
  archiveAttributeFiles,
  contractVersion,
  expectedLibraries,
  listTarball,
  readFromTarball,
  sourceSha256,
  trackedSourceFiles,
  vendorSums,
};

// Command line, for scripts/pack-keystore.sh.
const COMMANDS = {
  "source-sha": (repo) => `${sourceSha256(repo)}\n`,
  "contract-version": (repo) => `${contractVersion(repo)}\n`,
  sums: (tarball) => vendorSums(tarball),
  get: (what) => {
    const values = {
      budget: BUDGET_BYTES,
      tarball: TARBALL_NAME,
      sums: SUMS_NAME,
    };
    if (!Object.hasOwn(values, what))
      throw new Error(`unknown setting: ${what}`);
    return `${values[what]}\n`;
  },
  "write-index-stub": (file) => {
    fs.writeFileSync(file, INDEX_STUB);
    return "";
  },
  "build-field": (tarball, field) => {
    const build = JSON.parse(readFromTarball(tarball, "package/BUILD.json"));
    if (typeof build[field] !== "string") throw new Error(`no field: ${field}`);
    return `${build[field]}\n`;
  },
};

if (require.main === module) {
  const [command, ...args] = process.argv.slice(2);
  if (!Object.hasOwn(COMMANDS, command) || args.length === 0) {
    process.stderr.write(
      `usage: keystoreVendor.js ${Object.keys(COMMANDS).join(" | ")} <argument>...\n`,
    );
    process.exit(2);
  }
  process.stdout.write(COMMANDS[command](...args));
}
