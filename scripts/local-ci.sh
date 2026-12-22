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

# Run inside a memory-capped systemd scope pinned to a few CPUs, so a runaway run is killed instead of exhausting the
# machine's RAM. Jest sizes its worker pool from the CPUs it may use (one ts-jest worker per CPU exceeded 12G on a
# 24-CPU machine), so the CPU pin also caps Jest, for any PR's commit. SB_CI_MEMORY (default 12G) and SB_CI_CPUS
# (default 6) set the limits; SB_CI_SCOPED=1 skips both.
if [ -z "${SB_CI_SCOPED:-}" ] && command -v systemd-run >/dev/null 2>&1 && command -v taskset >/dev/null 2>&1; then
  export SB_CI_SCOPED=1
  cpus="${SB_CI_CPUS:-6}"
  [[ "$cpus" =~ ^[1-9][0-9]?$ ]] || { echo "SB_CI_CPUS must be 1..99" >&2; exit 2; }
  exec systemd-run --user --scope -q -p MemoryMax="${SB_CI_MEMORY:-12G}" -p MemorySwapMax=0 -- \
    taskset -c "0-$((cpus - 1))" "$0" "$@"
fi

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

base_sha="$(gh pr view "$pr" --json baseRefOid -q .baseRefOid)"
git -C "$repo_root" fetch -q origin "$base_sha"
step "Secret scan" bash "$repo_root/scripts/gitleaks-range.sh" "$base_sha" "$sha"
step "Hook tests" bash -c 'for t in scripts/pre-push-hook.test.sh scripts/pre-push-check.test.sh .claude/hooks/block-no-verify.test.sh scripts/gitleaks-range.test.sh; do bash "$t" || exit 1; done'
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
