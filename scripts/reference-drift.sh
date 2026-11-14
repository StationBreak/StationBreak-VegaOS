#!/usr/bin/env bash
# Reports how far the reference app has moved past the commit this port is pinned to (REFERENCE_COMMIT), grouped by
# what a port has to follow. With --issue it opens or updates one "Reference drift" issue in this repository (needs
# `gh` with issues: write); without it, it prints the report.
#
#   scripts/reference-drift.sh [--issue]
#
# Reads only the public reference repository. Runs no tests.
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
pin="$(tr -d '[:space:]' <"$root/REFERENCE_COMMIT")"
[[ "$pin" =~ ^[0-9a-f]{7,40}$ ]] || { echo "REFERENCE_COMMIT is not a commit id" >&2; exit 2; }
url="https://github.com/StationBreak/stationbreaktv"
title="Reference drift: the reference has changed since REFERENCE_COMMIT"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git clone -q --filter=blob:none --no-checkout "$url.git" "$work/ref"
cd "$work/ref"
head="$(git rev-parse origin/HEAD)"
total="$(git rev-list --count "$pin..$head")"

# Groups, most important first. A commit is listed under every group it touches.
groups=(
  "Rules format and engine (must follow: channels must match)|docs/rules-format docs/rules-format.md core/rules core/engine core/scheduler core/model core/domain"
  "Shared test material (vectors, examples, fixtures)|core/testing docs/rules-format/vectors docs/rules-format/examples docs/rules-format/fixtures"
  "Decisions (ADRs)|docs/adr"
  "Server and playback behaviour|data/jellyfin data/library data/settings core/playback"
  "App features (parity)|feature app core/ui docs/BACKLOG.md docs/SPEC.md"
)

report="$work/report.md"
{
  printf 'The reference is **%s commits** past this repo'"'"'s pin.\n\n' "$total"
  printf -- '- Pin: [`%s`](%s/commit/%s)\n- Reference main: [`%s`](%s/commit/%s)\n- Compare: %s/compare/%s...%s\n\n' \
    "${pin:0:8}" "$url" "$pin" "${head:0:8}" "$url" "$head" "$url" "${pin:0:12}" "${head:0:12}"
  for g in "${groups[@]}"; do
    name="${g%%|*}"
    read -r -a paths <<<"${g#*|}"
    lines="$(git log --format="- [\`%h\`]($url/commit/%H) %s" "$pin..$head" -- "${paths[@]}")"
    n=$([ -n "$lines" ] && wc -l <<<"$lines" || echo 0)
    printf '## %s: %s\n\n' "$name" "$n"
    [ -n "$lines" ] && printf '%s\n' "$lines"
    printf '\n'
  done
  printf 'To catch up: bump `REFERENCE_COMMIT` on a branch, run the tests (they read the reference at the pin), and port what fails, '
  printf 'one reference change at a time, with the reference commit as the spec.\n\n'
  printf 'Updated by `scripts/reference-drift.sh` (workflow `reference-drift`). The issue body is replaced on every run.\n'
} >"$report"

if [ "${1:-}" != "--issue" ]; then
  cat "$report"
  exit 0
fi

cd "$root"
existing="$(gh issue list --state open --search "\"$title\" in:title" --json number,title -q ".[] | select(.title == \"$title\") | .number" | head -1)"
if [ "$total" = 0 ]; then
  [ -n "$existing" ] && gh issue close "$existing" --comment "The pin is at reference main; no drift."
  exit 0
fi
if [ -n "$existing" ]; then
  gh issue edit "$existing" --body-file "$report" >/dev/null
  echo "updated #$existing"
else
  gh issue create --title "$title" --body-file "$report"
fi
