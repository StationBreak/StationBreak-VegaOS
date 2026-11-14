#!/usr/bin/env bash
# Runs the same checks as .github/workflows/ci.yml (both jobs) on a PR's head commit, locally, and (with --post)
# posts a one-comment summary on the PR. Used for stacked PRs, which GitHub CI no longer runs
# (see docs/local-ci.md).
#
#   scripts/local-ci.sh <pr-number> [--post]
#
# The checks run in a temporary worktree under a fresh directory, so the current checkout is untouched.
# The comment carries only the commit, each step's result and the test totals: no logs.
set -euo pipefail

pr="${1:?usage: scripts/local-ci.sh <pr-number> [--post]}"
post="${2:-}"
[[ "$pr" =~ ^[0-9]+$ ]] || { echo "PR number must be digits" >&2; exit 2; }

repo_root="$(git rev-parse --show-toplevel)"
sha="$(gh pr view "$pr" --json headRefOid -q .headRefOid)"
# A fresh parent directory: scripts/reference.sh checks the reference out next to the worktree.
base="$(mktemp -d)"
work="$base/repo"
log="$base/ci.log"
trap 'git -C "$repo_root" worktree remove --force "$work" >/dev/null 2>&1 || true; rm -rf "$base"' EXIT

git -C "$repo_root" fetch -q origin "pull/$pr/head"
git -C "$repo_root" worktree add -q --detach "$work" "$sha"
cd "$work"

results=()
failed=0
step() {
  local name="$1"
  shift
  if "$@" >>"$log" 2>&1; then
    results+=("| $name | pass |")
  else
    results+=("| $name | **FAIL** |")
    failed=1
  fi
}

step "npm ci" npm ci --no-audit --no-fund
step "Reference" ./scripts/reference.sh
step "Lint" npm run lint
step "Build" npm run build
step "Test" npm test
step "App npm ci" npm --prefix app ci --no-audit --no-fund
step "App lint" npm --prefix app run lint
step "App type-check" npm --prefix app run typecheck
step "App test" npm --prefix app test

totals="$(grep -E '^Tests: +' "$log" | sed 's/^Tests: *//' | paste -sd '|' - | sed 's/|/; /g' || true)"
verdict=$([ "$failed" = 0 ] && echo "PASS" || echo "FAIL")

body="$(
  printf 'Local CI: **%s** on `%s`\n\n' "$verdict" "$sha"
  printf 'Same steps as `.github/workflows/ci.yml`, run with `scripts/local-ci.sh` (GitHub CI runs only on PRs into main; see `docs/local-ci.md`).\n\n'
  printf '| Step | Result |\n|---|---|\n'
  printf '%s\n' "${results[@]}"
  [ -n "$totals" ] && printf '\nTests: %s\n' "$totals"
)"

echo "$body"
if [ "$failed" != 0 ]; then
  echo "--- last 40 log lines ---"
  tail -40 "$log"
fi
if [ "$post" = "--post" ]; then
  gh pr comment "$pr" --body "$body"
fi
exit "$failed"
