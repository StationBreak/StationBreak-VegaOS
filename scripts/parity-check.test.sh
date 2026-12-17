#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests scripts/parity-check.sh against a throwaway Fire repository: a matching table, a Fire file changed after its
# row was checked, a new Fire screen file with no row, a moved file, a status with no issue, an unknown status, a
# missing port file and a "Checked at" that is not a commit; and the clone mode, which pins the tag: it checks Fire at the tag and
# not at a later commit, and fails on a missing tag or a tag that is not the pinned commit.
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
expect "a moved Fire file fails" fail "GuideScreen.kt is not on Fire"

# Clone mode: a Fire repository with a tag, and a commit after it that changes the screen file.
tagged="$work/tagged"
git clone -q "$fire" "$tagged" 2>/dev/null
cd "$tagged"
git config user.email t@example.test
git config user.name t
git config commit.gpgsign false
git checkout -q --detach "$first"
git tag v1.0.0
git checkout -q -B main origin/HEAD 2>/dev/null || git checkout -q -B main "$(cd "$fire" && git rev-parse HEAD)"
cd "$here"
clone() { # <description> <want: ok|fail> <message fragment> [env assignments...]
  local desc="$1" want="$2" frag="$3" out code=0
  shift 3
  out="$(env PARITY_SPEC="$work/parity.md" PARITY_REPO="file://$tagged" "$@" bash "$here/parity-check.sh" 2>&1)" || code=$?
  if { [ "$want" = ok ] && [ "$code" = 0 ] && grep -qF -- "$frag" <<<"$out"; } || { [ "$want" = fail ] && [ "$code" = 1 ] && grep -qF -- "$frag" <<<"$out"; }; then
    echo "ok   $desc"
  else
    echo "FAIL $desc (exit $code)"
    printf '%s\n' "$out"
    failures=$((failures + 1))
  fi
}
table "| Guide | \`~f/guide/ui/GuideScreen.kt\` | - | same | $first | |"
clone "the clone is checked at the tag, not at the later commits that changed the file" ok "match Fire v1.0.0 $first" PARITY_COMMIT="$first"
clone "a tag that is not the pinned commit fails" fail "not deadbee" PARITY_COMMIT=deadbee
clone "a missing tag fails" fail "no tag v9.9.9" PARITY_TAG=v9.9.9

[ "$failures" = 0 ] || { echo "$failures failure(s)"; exit 1; }
echo "all parity-check tests passed"
