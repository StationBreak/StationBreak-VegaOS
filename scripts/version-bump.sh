#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# The version bump that runs after merges to main (.github/workflows/version-bump.yml), as stationbreaktv's. version.txt
# holds main's version, MAJOR.MINOR.PATCH. The commits after the last one that changed version.txt (merges skipped) set
# the bump, by Conventional Commit type:
#   - a breaking change (a `!` after the type or scope, or a `BREAKING CHANGE:` footer): MAJOR + 1, or MINOR + 1 while
#     MAJOR is 0 (SemVer 0.x),
#   - otherwise any `feat`: MINOR + 1, PATCH 0,
#   - otherwise any commit: PATCH + 1.
# It writes the new version to version.txt and to the app's copies (manifest.toml, package.json, the lockfile's two, and
# APP_VERSION), which app/src/versions.test.ts keeps equal. Prints the new version; with no commits since the last bump
# it changes nothing and prints nothing.
#
# Usage: scripts/version-bump.sh          (from the repository root)
#
# Commit text is untrusted: only counts and the new version are printed.
set -euo pipefail

subject_re='^([A-Za-z]+)(\(([^)]*)\))?(!)?:[[:space:]]+(.+)$'
footer_re=$'(^|\n)BREAKING[ -]CHANGE:'

file=version.txt
[ -f "$file" ] || { echo "version-bump.sh: no $file" >&2; exit 1; }
current="$(tr -d '[:space:]' <"$file")"
if ! [[ "$current" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$ ]]; then
  echo "version-bump.sh: $file does not hold MAJOR.MINOR.PATCH" >&2
  exit 1
fi
major=$((BASH_REMATCH[1])) minor=$((BASH_REMATCH[2])) patch=$((BASH_REMATCH[3]))

if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  echo "version-bump.sh: this is a shallow clone; fetch the full history first" >&2
  exit 1
fi
last="$(git log -1 --format=%H -- "$file")"
shas="$(git rev-list --no-merges "$last..HEAD")"

breaking=0 features=0 others=0
while IFS= read -r full; do
  [ -n "$full" ] || continue
  subject="$(git log -1 --format=%s "$full")"
  body="$(git log -1 --format=%b "$full")"
  type="" bang=""
  if [[ "$subject" =~ $subject_re ]]; then
    type="${BASH_REMATCH[1],,}"
    bang="${BASH_REMATCH[4]}"
  fi
  if [ -n "$bang" ] || [[ "$body" =~ $footer_re ]]; then
    breaking=$((breaking + 1))
  elif [ "$type" = feat ]; then
    features=$((features + 1))
  else
    others=$((others + 1))
  fi
done <<<"$shas"

if [ "$breaking" -gt 0 ] && [ "$major" -gt 0 ]; then
  major=$((major + 1)) minor=0 patch=0
elif [ "$breaking" -gt 0 ] || [ "$features" -gt 0 ]; then
  minor=$((minor + 1)) patch=0
elif [ "$others" -gt 0 ]; then
  patch=$((patch + 1))
else
  exit 0
fi
# The build-number limits (docs/release.md): MINOR and PATCH 0 to 999, MAJOR 20 or below. Refuse rather than write a
# version no tag can have.
if [ "$major" -gt 20 ] || [ "$minor" -gt 999 ] || [ "$patch" -gt 999 ]; then
  echo "version-bump.sh: $major.$minor.$patch is above the version limits; decide the next MAJOR or MINOR by hand and edit version.txt in a PR" >&2
  exit 1
fi
new="$major.$minor.$patch"

# Each copy changes only the app's own version: the first match in the file, and for the lockfile the first two (the
# root's and packages[""]), so a dependency that has the same version is left alone.
replace() { # <file> <old regex> <new text> <times>
  [ -f "$1" ] || { echo "version-bump.sh: no $1" >&2; exit 1; }
  grep -q "$2" "$1" || { echo "version-bump.sh: $1 does not carry $current" >&2; exit 1; }
  local n
  for ((n = 0; n < $4; n++)); do
    sed -i "0,/$2/s//$3/" "$1"
  done
}
replace app/manifest.toml "^version = \"$current\"" "version = \"$new\"" 1
replace app/package.json "\"version\": \"$current\"" "\"version\": \"$new\"" 1
replace app/package-lock.json "\"version\": \"$current\"" "\"version\": \"$new\"" 2
replace app/src/session/client.ts "APP_VERSION = \"$current\"" "APP_VERSION = \"$new\"" 1
printf '%s\n' "$new" >"$file"
echo "$new"
