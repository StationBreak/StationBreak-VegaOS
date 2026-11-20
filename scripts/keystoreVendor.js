// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
//
// The hashes behind app/vendor/stationbreak-keystore.tgz (docs/native-keystore.md). One copy, used by
// scripts/pack-keystore.sh to write them and by the app's Jest tests (app/src/keystore/nativePackaging.test.ts) to
// check them, so the two cannot disagree. Plain CommonJS: it runs under Node with no install.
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

/** The tarball's stable name, and the module's path inside it. */
const TARBALL_NAME = "stationbreak-keystore.tgz";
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
    {
      cwd: repoRoot,
    },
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

/**
 * The text of app/vendor/stationbreak-keystore.sha256: `sha256sum` lines for the tarball, then for each `.so` inside
 * it (by its path inside the tarball). The tarball line names the file as it sits next to the sums file.
 */
function vendorSums(tarball) {
  const lines = [`${sha256(fs.readFileSync(tarball))}  ${TARBALL_NAME}`];
  for (const entry of expectedLibraries()) {
    lines.push(`${sha256(readFromTarball(tarball, entry))}  ${entry}`);
  }
  return `${lines.join("\n")}\n`;
}

module.exports = {
  ARCHES,
  LIB_NAME,
  SOURCE_PATHS,
  TARBALL_NAME,
  VARIANTS,
  archiveAttributeFiles,
  expectedLibraries,
  listTarball,
  lfNormalised,
  readFromTarball,
  sourceSha256,
  trackedSourceFiles,
  vendorSums,
};

// Command line, for scripts/pack-keystore.sh: `source-sha <repo>` or `sums <tarball>`.
if (require.main === module) {
  const [command, argument] = process.argv.slice(2);
  if (command === "source-sha" && argument) {
    process.stdout.write(`${sourceSha256(argument)}\n`);
  } else if (command === "sums" && argument) {
    process.stdout.write(vendorSums(argument));
  } else {
    process.stderr.write(
      "usage: keystoreVendor.js source-sha <repo> | sums <tarball>\n",
    );
    process.exit(2);
  }
}
