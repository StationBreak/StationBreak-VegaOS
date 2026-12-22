#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests for pr-title-check.sh. Usage: bash .github/scripts/pr-title-check.test.sh
set -uo pipefail
script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/pr-title-check.sh"
failures=0
expect() { # <exit code> <title>
  PR_TITLE="$2" bash "$script" >/dev/null 2>&1
  got=$?
  if [ "$got" -ne "$1" ]; then echo "FAIL '$2': exit $got, want $1"; failures=$((failures + 1)); else echo "ok   '$2'"; fi
}
expect 0 'feat: add a thing'
expect 0 'fix(emby): no dead end (#1585)'
expect 0 'feat(app)!: drop the old key map'
expect 0 'chore(deps): update dependency foo to v2'
expect 0 'revert: feat(x): y'
expect 1 ''
expect 1 'Add a thing'
expect 1 'feature: add a thing'
expect 1 'feat:no space'
expect 1 'feat: '
expect 1 'Feat: capital type'
expect 1 'feat(): empty scope'
expect 1 $'feat: one\ntwo'
if [ "$failures" -gt 0 ]; then echo "$failures failed"; exit 1; fi
echo "all passed"
