#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests scripts/parity-check.sh against a throwaway Fire repository: a matching table, a Fire file changed after its
# row was checked, a new Fire screen file with no row, a moved file, a status with no issue, an unknown status, a
# missing port file and a "Checked at" that is not a commit.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0

fire="$work/fire"
guide="feature/guide/src/main/kotlin/tv/stationbreak/feature/guide/ui"
mkdir -p "$fire/$guide" "$fire/feature/guide/src/test"
cd "$fire"
git init -q .
git config user.email t@example.test
git config user.name t
git config commit.gpgsign false
printf '@Composable\nfun Guide() {}\n' >"$guide/GuideScreen.kt"
printf 'fun notAScreen() {}\n' >"$guide/GuideMath.kt"
printf '@Composable\nfun Preview() {}\n' >feature/guide/src/test/GuidePreview.kt
git add -A && git commit -q -m one
first="$(git rev-parse --short HEAD)"

table() { # <row> : a spec with one row
  printf '| Screen | Fire files | Port files | Status | Checked at | Issue |\n| --- | --- | --- | --- | --- | --- |\n%s\n' "$1" >"$work/parity.md"
}
expect() { # <description> <want: ok|fail> [message fragment]
  local out code=0
  out="$(cd "$here" && PARITY_SPEC="$work/parity.md" bash "$here/parity-check.sh" "$fire" 2>&1)" || code=$?
  if { [ "$2" = ok ] && [ "$code" = 0 ]; } || { [ "$2" = fail ] && [ "$code" = 1 ] && grep -qF -- "${3:-}" <<<"$out"; }; then
    echo "ok   $1"
  else
    echo "FAIL $1 (exit $code)"
    printf '%s\n' "$out"
    failures=$((failures + 1))
  fi
}

table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | \`app/src/App.tsx\` | same | $first | |"
expect "a matching table passes; non-screen and test files need no row" ok
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | - | differs | $first | #1 |"
expect "a gap with an issue passes" ok
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | - | differs | $first | |"
expect "a gap with no issue fails" fail "needs an issue"
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | - | close | $first | #1 |"
expect "an unknown status fails" fail "status 'close'"
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | \`app/src/Nope.tsx\` | same | $first | |"
expect "a missing port file fails" fail "port file app/src/Nope.tsx does not exist"
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | - | same | 0000000 | |"
expect "a Checked at that is not a commit fails" fail "is not a Fire commit"

printf '@Composable\nfun Guide() { Text() }\n' >"$guide/GuideScreen.kt"
git commit -q -am two
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | - | same | $first | |"
expect "a Fire file changed after Checked at fails" fail "GuideScreen.kt changed after $first"
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | - | same | $(git rev-parse --short HEAD) | |"
expect "moving Checked at to the compared commit passes" ok

printf '@Composable\nfun Hints() {}\n' >"$guide/GuideHints.kt"
git add -A && git commit -q -m three
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | - | same | $(git rev-parse --short HEAD) | |"
expect "a new Fire screen file with no row fails" fail "no row lists the Fire screen file $guide/GuideHints.kt"

git mv "$guide/GuideScreen.kt" "$guide/Guide.kt"
git commit -q -m four
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` \`~f/guide/ui/GuideHints.kt\` | - | same | $(git rev-parse --short HEAD) | |"
expect "a moved Fire file fails" fail "GuideScreen.kt is not on Fire main"

[ "$failures" = 0 ] || { echo "$failures failure(s)"; exit 1; }
echo "all parity-check tests passed"
