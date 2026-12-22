#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests .githooks/pre-push with real pushes to a bare remote and a stub scripts/pre-push-check. No network.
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

git init -q --bare "$work/origin.git"
git -c init.defaultBranch=main init -q "$work/repo"
cd "$work/repo"
git config user.email t@example.test
git config user.name t
git config commit.gpgsign false
git config tag.gpgsign false
git config core.hooksPath .githooks
git remote add origin "$work/origin.git"
git commit -q --allow-empty -m base
git push -q origin main
git remote set-head origin main

mkdir .githooks scripts
cp "$here/../.githooks/pre-push" .githooks/
# The stub records its arguments and fails when STUB_FAIL is 1.
export STUB_OUT="$work/args" STUB_FAIL=0
cat >scripts/pre-push-check <<'STUB'
echo "$*" >"$STUB_OUT"
[ "$STUB_FAIL" = 0 ]
STUB
git checkout -q -b feat
git add .githooks scripts
git commit -q -m feat
base="$(git rev-parse origin/main)"
tip="$(git rev-parse HEAD)"

push() { # <refspec>: pushes through the hook; its output goes to $work/out.
  rm -f "$STUB_OUT"
  git push origin "$1" >"$work/out" 2>&1
}
passes() { # <description> <refspec>: the push succeeds and the check got the merge-base and the tip.
  local rc=0
  push "$2" && [ "$(cat "$STUB_OUT")" = "$base $tip" ] || rc=1
  check "$1" "$rc"
}
refused() { # <description> <refspec> <text in the refusal>
  local rc=0
  if push "$2" || ! grep -qF -- "$3" "$work/out"; then rc=1; fi
  check "$1" "$rc"
}

passes clean_push_runs_check_with_merge_base_and_tip HEAD:refs/heads/clean

echo dirty >>scripts/pre-push-check
refused dirty_tree_is_refused HEAD:refs/heads/dirty "checked-out state failed"
git checkout -q scripts/pre-push-check

cp .git/index "$work/index"
echo garbage >.git/index
refused failing_git_status_is_refused HEAD:refs/heads/broken "git status failed"
cp "$work/index" .git/index

git branch other main
refused commit_that_is_not_head_is_refused other:refs/heads/other "checked-out state failed"

STUB_FAIL=1
refused failing_check_is_refused HEAD:refs/heads/fail "scripts/pre-push-check failed"

git tag v1 other
rc=0
push refs/tags/v1 && [ ! -e "$STUB_OUT" ] || rc=1
check tag_push_is_skipped "$rc"
STUB_FAIL=0

git symbolic-ref --delete refs/remotes/origin/HEAD
passes missing_origin_head_falls_back_to_origin_main HEAD:refs/heads/fallback

git checkout -q --orphan lone
git commit -q -m lone
refused no_shared_history_is_refused HEAD:refs/heads/lone "merge-base failed"

if [ "$failures" -ne 0 ]; then echo "$failures check(s) failed"; exit 1; fi
