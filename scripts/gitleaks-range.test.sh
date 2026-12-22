#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests scripts/gitleaks-range.sh with the real gitleaks (8.30.1 on PATH, or Docker) on throwaway repositories.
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

# A token shaped like a GitHub one, made at run time so that no scanner trips on this file.
token="ghp_$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 36 || true)"
leak="token = \"$token\""

git -c init.defaultBranch=main init -q "$work/repo"
cd "$work/repo"
git config user.email t@example.test
git config user.name t
git config commit.gpgsign false
git config tag.gpgsign false
git commit -q --allow-empty -m base
git tag base

commit() { git add -A && git commit -q -m change; }
fresh() { git checkout -q -f -B case base && git clean -qfdx && rm -f .git/info/attributes; }
scan() { bash "$here/gitleaks-range.sh" "$@" >"$work/out" 2>&1; }
# The refusal must be a finding, not a scan that could not run.
refused() { # <description>
  local rc=0
  if scan base HEAD || ! grep -q 'leaks found: ' "$work/out"; then rc=1; cat "$work/out"; fi
  check "$1" "$rc"
}

fresh
echo hello >f.txt
commit
rc=0
scan base HEAD && grep -q 'no leaks found' "$work/out" || { rc=1; cat "$work/out"; }
check clean_commit_passes "$rc"

fresh
echo "$leak" >f.txt
commit
refused secret_is_refused

fresh
echo "$leak # gitleaks:allow" >f.txt
commit
refused inline_allow_is_ignored

fresh
echo "$leak" >f.txt
commit
echo "$(git rev-parse HEAD):f.txt:github-pat:1" >.gitleaksignore
commit
refused branch_gitleaksignore_is_ignored

fresh
printf '[extend]\nuseDefault = true\n[[allowlists]]\npaths = [".*"]\n' >.gitleaks.toml
echo "$leak" >f.txt
commit
refused branch_config_is_ignored

# git reads attributes from different places depending on its version and on how the repository is opened, so the
# entry is also written where it always applies.
fresh
echo '*.txt -diff' | tee .git/info/attributes >.gitattributes
echo "$leak" >f.txt
commit
refused no_diff_attribute_is_refused

fresh
printf 'a\0b\n%s\n' "$leak" >f.txt
commit
refused secret_in_a_binary_file_is_refused

fresh
echo side >side.txt
commit
git branch -q -f side
git checkout -q -B case base
echo main >main.txt
commit
git merge -q --no-ff --no-commit side >/dev/null 2>&1
echo "$leak" >resolution.txt
commit
refused secret_only_in_a_merge_resolution_is_refused

fresh
rc=0
if scan base no-such-rev || ! grep -q 'cannot resolve no-such-rev' "$work/out"; then rc=1; fi
check unresolvable_tip_is_refused "$rc"
rc=0
if scan no-such-rev HEAD || ! grep -q 'cannot resolve base no-such-rev' "$work/out"; then rc=1; fi
check unresolvable_base_is_refused "$rc"

# Another gitleaks version on PATH, and no docker: refused rather than trusted.
mkdir "$work/bin"
for tool in bash git mktemp rm; do ln -s "$(command -v "$tool")" "$work/bin/$tool"; done
printf '#!/bin/sh\necho 8.0.0\n' >"$work/bin/gitleaks"
chmod +x "$work/bin/gitleaks"
echo hello >f.txt
commit
rc=0
if PATH="$work/bin" scan base HEAD || ! grep -q 'need gitleaks' "$work/out"; then rc=1; cat "$work/out"; fi
check other_gitleaks_version_is_not_used "$rc"

if [ "$failures" -ne 0 ]; then echo "$failures check(s) failed"; exit 1; fi
