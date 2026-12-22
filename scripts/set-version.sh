#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Writes a version into the app's copies of the version (manifest.toml, package.json, the lockfile's two, and
# APP_VERSION), which app/src/versions.test.ts keeps equal. release.yml runs it with the tag's
# version before it builds, so the source never needs a bump.
#
# Usage: scripts/set-version.sh MAJOR.MINOR.PATCH     (from the repository root)
set -euo pipefail

current="$(node -p 'require("./app/package.json").version')"
new="${1:-}"
if ! [[ "$new" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$ ]]; then
  echo "set-version.sh: give MAJOR.MINOR.PATCH" >&2
  exit 2
fi

# Each copy changes only the app's own version: the first match in the file, and for the lockfile the first two (the
# root's and packages[""]), so a dependency that has the same version is left alone.
replace() { # <file> <old regex> <new text> <times>
  [ -f "$1" ] || { echo "set-version.sh: no $1" >&2; exit 1; }
  grep -q "$2" "$1" || { echo "set-version.sh: $1 does not carry $current" >&2; exit 1; }
  local n
  for ((n = 0; n < $4; n++)); do
    sed -i "0,/$2/s//$3/" "$1"
  done
}
replace app/manifest.toml "^version = \"$current\"" "version = \"$new\"" 1
replace app/package.json "\"version\": \"$current\"" "\"version\": \"$new\"" 1
replace app/package-lock.json "\"version\": \"$current\"" "\"version\": \"$new\"" 2
replace app/src/session/client.ts "APP_VERSION = \"$current\"" "APP_VERSION = \"$new\"" 1
