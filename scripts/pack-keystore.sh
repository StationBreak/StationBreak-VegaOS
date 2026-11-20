#!/usr/bin/env bash
# Builds the native keystore module and packs it as app/vendor/stationbreak-keystore.tgz (docs/native-keystore.md).
#
#   scripts/pack-keystore.sh            build and write app/vendor/stationbreak-keystore.tgz and .sha256
#   scripts/pack-keystore.sh --verify   rebuild the same commit and compare each .so's sha256 with the committed
#                                       app/vendor/stationbreak-keystore.sha256; writes nothing. Exit 1 on a difference.
#
# --verify is the RELEASE GATE: run it on a second machine before a release (docs/native-keystore.md). The tarball
# line is not compared (BUILD.json carries the builder label, which differs by machine); the binaries are.
#
# Needs the Vega SDK (`vega` on PATH: `source ~/vega/env`), node, npm, git and tar. CI has no SDK, so the tarball is
# checked in and CI only checks it (app/src/keystore/nativePackaging.test.ts).
#
# It builds from the COMMITTED source (`git archive HEAD`), so a dirty tree is refused: the sourceSha256 in BUILD.json
# must describe files a reviewer can see. Debug and Release, for aarch64, armv7 and x86_64.
#
# The build runs under /tmp/stationbreak-keystore-pack (removed afterwards); keep that path the same on every machine.
#
# Optional: KEYSTORE_BUILDER_LABEL, a generic label for BUILD.json (default "workstation"). Never a person's name.
#
# After it runs: commit app/vendor/*, then in app/ run `npm install --ignore-scripts` so package-lock.json records the
# new integrity (a re-pack changes it, and the CI test fails until the lock matches).
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && git rev-parse --show-toplevel)"
vendor="$repo/app/vendor"
name="stationbreak-keystore"
budget=$((3 * 1024 * 1024))

mode="build"
case "${1:-}" in
  "") ;;
  --verify) mode="verify" ;;
  *) echo "usage: scripts/pack-keystore.sh [--verify]" >&2; exit 2 ;;
esac

for tool in vega node npm git tar; do
  command -v "$tool" >/dev/null 2>&1 || { echo "pack-keystore: '$tool' not found (the Vega SDK: source ~/vega/env)" >&2; exit 1; }
done

cd "$repo"
if [ -n "$(git status --porcelain -- native/keystore app/src/keystore/keystoreContract.ts scripts/pack-keystore.sh)" ]; then
  echo "pack-keystore: uncommitted changes under native/keystore, the contract file or this script; commit them first" >&2
  exit 1
fi

# A FIXED path, not mktemp: the build embeds the source path in the binary, so a different path would give a different
# .so from the same source, and a rebuild on a second machine could never match. rm does not follow a symlink at the
# last component, and mkdir fails if something is put there in between.
stage="/tmp/stationbreak-keystore-pack"
rm -rf "$stage"
mkdir -m 700 "$stage"
trap 'rm -rf "$stage"' EXIT

git archive HEAD native/keystore | tar -x -C "$stage"
module="$stage/native/keystore"
# `git archive` honours export-ignore and export-subst; the build must be of exactly the files the hash covers.
git ls-files -z native/keystore | while IFS= read -r -d '' file; do
  cmp -s "$file" "$stage/$file" || { echo "pack-keystore: $file differs in the archive (export-ignore or export-subst?)" >&2; exit 1; }
done

(cd "$module" && vega build -b Debug && vega build -b Release)

# The debug symbols are several MB each and not needed on a device.
find "$module/dist" -name '*.so.debug' -delete
# The package has no JS of its own (the app talks to the turbo module through the registry); `main` still needs a file.
printf 'module.exports = {};\n' > "$module/dist/index.js"

contract="$(sed -n 's/^export const KEYSTORE_CONTRACT_VERSION = \([0-9][0-9]*\);$/\1/p' app/src/keystore/keystoreContract.ts)"
[ -n "$contract" ] || { echo "pack-keystore: cannot read the contract version" >&2; exit 1; }
sdk="$(vega --version 2>/dev/null | sed -n 's/^Active SDK Version: *//p' | head -n 1)"
[ -n "$sdk" ] || { echo "pack-keystore: cannot read the SDK version from 'vega --version'" >&2; exit 1; }

SDK="$sdk" CONTRACT="$contract" LABEL="${KEYSTORE_BUILDER_LABEL:-workstation}" \
  SOURCE_SHA="$(node scripts/keystoreVendor.js source-sha "$repo")" \
  node -e '
    const e = process.env;
    const build = { sdkVersion: e.SDK, builder: e.LABEL, contractVersion: Number(e.CONTRACT), sourceSha256: e.SOURCE_SHA };
    process.stdout.write(JSON.stringify(build, null, 2) + "\n");
  ' > "$module/BUILD.json"

mkdir -p "$stage/out" "$vendor"
# --ignore-scripts: nothing runs while packing. The package has no scripts at all.
(cd "$module" && npm pack --ignore-scripts --pack-destination "$stage/out" >/dev/null)
packed=("$stage"/out/*.tgz)
[ "${#packed[@]}" -eq 1 ] || { echo "pack-keystore: expected one tarball" >&2; exit 1; }

size="$(wc -c < "${packed[0]}")"
[ "$size" -le "$budget" ] || { echo "pack-keystore: tarball is $size bytes, over the 3 MB budget" >&2; exit 1; }

if [ "$mode" = "verify" ]; then
  node scripts/keystoreVendor.js sums "${packed[0]}" > "$stage/out/rebuilt.sha256"
  if diff <(grep ' package/' "$vendor/$name.sha256") <(grep ' package/' "$stage/out/rebuilt.sha256"); then
    echo "verify: every .so matches app/vendor/$name.sha256 (reproducible)"
    exit 0
  fi
  echo "verify: the rebuilt .so differ from app/vendor/$name.sha256 (NOT reproducible); record it in the release notes" >&2
  exit 1
fi

cp "${packed[0]}" "$vendor/$name.tgz"
node scripts/keystoreVendor.js sums "$vendor/$name.tgz" > "$vendor/$name.sha256"
echo "wrote app/vendor/$name.tgz ($size bytes) and app/vendor/$name.sha256"
echo "next: commit them, then run 'npm install --ignore-scripts' in app/ to update package-lock.json"
