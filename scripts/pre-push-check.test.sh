#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests that scripts/pre-push-check hands the secret scan its range and fails when the scan does. No gitleaks.
set -euo pipefail

# A hook exports GIT_DIR and friends; without this the git calls below would hit the real repo.
unset $(git rev-parse --local-env-vars)

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0

check() { # <description> <condition exit status>
  if [ "$2" -eq 0 ]; then echo "ok   $1"; else echo "FAIL $1"; failures=$((failures + 1)); fi
}

git init -q "$work/repo"
cd "$work/repo"
mkdir scripts
cp "$here/pre-push-check" scripts/
# The stub records its arguments and exits with SCAN_EXIT.
printf '#!/bin/sh\necho "$*" >"%s"\nexit "$SCAN_EXIT"\n' "$work/scan.args" >scripts/gitleaks-range.sh
chmod +x scripts/gitleaks-range.sh

rc=1
if SCAN_EXIT=0 bash scripts/pre-push-check base tip && [ "$(cat "$work/scan.args")" = "base tip" ]; then rc=0; fi
check scan_gets_base_and_tip "$rc"
rc=0
if SCAN_EXIT=1 bash scripts/pre-push-check base tip; then rc=1; fi
check failing_scan_fails_the_check "$rc"

if [ "$failures" -ne 0 ]; then echo "$failures check(s) failed"; exit 1; fi
