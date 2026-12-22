#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests for set-version.sh, in a throwaway repository. Usage: bash scripts/set-version.test.sh
set -uo pipefail
script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/set-version.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; failures=$((failures + 1)); fi; }

mkdir -p "$work/app/src/session" && cd "$work" || exit 1
printf '[package]\nversion = "0.1.0"\n' >app/manifest.toml
printf '{\n  "name": "app",\n  "version": "0.1.0",\n  "dependencies": {"dep": {"version": "0.1.0"}}\n}\n' >app/package.json
printf '{\n  "version": "0.1.0",\n  "packages": {\n    "": {\n      "version": "0.1.0"\n    },\n    "node_modules/dep": {\n      "version": "0.1.0"\n    }\n  }\n}\n' >app/package-lock.json
echo 'export const APP_VERSION = "0.1.0";' >app/src/session/client.ts
check "sets the version" 'bash "$script" 1.2.3'
check "manifest" 'grep -qx "version = \"1.2.3\"" app/manifest.toml'
check "package.json, not its dependency" '[ "$(grep -c "\"version\": \"1.2.3\"" app/package.json)" -eq 1 ] && grep -q "\"version\": \"0.1.0\"" app/package.json'
check "lockfile, not its dependency" '[ "$(grep -c "\"version\": \"1.2.3\"" app/package-lock.json)" -eq 2 ] && grep -q "\"version\": \"0.1.0\"" app/package-lock.json'
check "client identity" 'grep -q "APP_VERSION = \"1.2.3\"" app/src/session/client.ts'
check "refuses a tag name" '! bash "$script" v1.2.3 2>/dev/null'

if [ "$failures" -gt 0 ]; then echo "$failures failed"; exit 1; fi
echo "all passed"
