#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests for version-bump.sh, in a throwaway repository. Usage: bash scripts/version-bump.test.sh
set -uo pipefail
script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/version-bump.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0

new_repo() { # <start version>
  rm -rf "$work/r" && mkdir "$work/r" && cd "$work/r" || exit 1
  git init -q -b main .
  git config user.email t@example.com && git config user.name t && git config commit.gpgsign false
  mkdir -p scripts app/src/session && cp "$script" scripts/
  echo "$1" >version.txt
  printf 'schema-version = 1\n\n[package]\ntitle = "X"\nversion = "%s"\nbuild-number = 1\n' "$1" >app/manifest.toml
  printf '{\n  "name": "app",\n  "version": "%s",\n  "dependencies": {"dep": {"version": "%s"}}\n}\n' "$1" "$1" >app/package.json
  printf '{\n  "name": "app",\n  "version": "%s",\n  "packages": {\n    "": {\n      "version": "%s"\n    },\n    "node_modules/dep": {\n      "version": "%s"\n    }\n  }\n}\n' "$1" "$1" "$1" >app/package-lock.json
  printf 'export const APP_VERSION = "%s";\n' "$1" >app/src/session/client.ts
  git add -A && git commit -q -m "chore: start"
}
commit() { echo "$RANDOM$1" >>"f.txt" && git add -A && git commit -q -m "$1" ${2:+-m "$2"}; }
expect() { # <name> <want version, or - for none> <want file>
  local out got
  out="$(bash scripts/version-bump.sh 2>&1)"
  got=$?
  if [ "$out" = "${2/#-/}" ] && [ "$(cat version.txt)" = "$3" ] && [ "$got" -eq 0 ]; then echo "ok   $1"; else
    echo "FAIL $1: exit $got, out '$out', file '$(cat version.txt)'"
    failures=$((failures + 1))
  fi
}

new_repo 0.1.0; commit "fix: a"; expect "fix is PATCH" 0.1.1 0.1.1
new_repo 0.1.0; commit "Plain English title"; expect "an untyped commit is PATCH" 0.1.1 0.1.1
new_repo 0.1.5; commit "fix: a"; commit "feat(x): b"; expect "feat is MINOR, PATCH resets" 0.2.0 0.2.0
new_repo 0.1.5; commit "fix!: b"; expect "bang while MAJOR is 0 is MINOR" 0.2.0 0.2.0
new_repo 1.1.5; commit "fix: b" "BREAKING CHANGE: gone"; expect "footer is MAJOR" 2.0.0 2.0.0
new_repo 0.1.0; expect "no commits since the version: nothing" - 0.1.0
new_repo 0.1.0; commit "fix: a"; bash scripts/version-bump.sh >/dev/null; git add -A; git commit -q -m "chore(release): 0.1.1"; expect "nothing after a bump" - 0.1.1
new_repo 0.1.0; commit "fix: a"; bash scripts/version-bump.sh >/dev/null
# The copies: all four move, and only the app's own version lines.
if grep -q 'version = "0.1.1"' app/manifest.toml && grep -q 'APP_VERSION = "0.1.1"' app/src/session/client.ts \
  && [ "$(grep -c '"version": "0.1.1"' app/package.json)" -eq 1 ] && [ "$(grep -c '"version": "0.1.1"' app/package-lock.json)" -eq 2 ] \
  && grep -q '"version": "0.1.0"' app/package.json && grep -q '"version": "0.1.0"' app/package-lock.json; then echo "ok   the copies move"; else
  echo "FAIL the copies"; failures=$((failures + 1)); fi
new_repo 0.1.999; commit "fix: a"; out="$(bash scripts/version-bump.sh 2>&1)"; if [ $? -ne 0 ] && [ "$(cat version.txt)" = 0.1.999 ]; then echo "ok   refuses PATCH above 999"; else echo "FAIL PATCH limit"; failures=$((failures + 1)); fi
new_repo 20.5.0; commit "feat!: z"; out="$(bash scripts/version-bump.sh 2>&1)"; if [ $? -ne 0 ]; then echo "ok   refuses MAJOR above 20"; else echo "FAIL MAJOR limit"; failures=$((failures + 1)); fi

if [ "$failures" -gt 0 ]; then echo "$failures failed"; exit 1; fi
echo "all passed"
