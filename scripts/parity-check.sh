#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Checks docs/parity.md against the Fire TV app's main branch: the screens, flow and look this port must match.
# The rules and the engine are left out on purpose: they follow REFERENCE_COMMIT and trail Fire until the UI is done.
#
#   scripts/parity-check.sh [fire-checkout]
#
# Without an argument it clones the public Fire repository (main). It fails when:
#   - a Fire screen file (a file with a @Composable under the screen folders below) has no row,
#   - a listed Fire file changed after its row's "Checked at" commit (look at the change, update the row, move the commit),
#   - a row's status is not `same` and it names no issue,
#   - a listed port file does not exist, or a row is malformed.
#
# Row shape: | Screen | Fire files | Port files | Status | Checked at | Issue |
# Fire paths may start with `~f/<feature>/` (feature/<feature>/src/main/kotlin/tv/stationbreak/feature/<feature>/) or
# `~ui/` (core/ui/src/main/kotlin/tv/stationbreak/core/ui/). Port paths are relative to the repository root; `-` means none.
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
spec="${PARITY_SPEC:-$root/docs/parity.md}"
screen_dirs=(feature/onboarding feature/guide feature/channels feature/live feature/settings)
statuses=" same differs missing unchecked "

if [ "$#" -ge 1 ]; then
  fire="$1"
else
  fire="$(mktemp -d)/fire"
  trap 'rm -rf "$(dirname "$fire")"' EXIT
  git clone -q --filter=blob:none https://github.com/StationBreak/stationbreaktv.git "$fire"
fi
head="$(git -C "$fire" rev-parse HEAD)"

expand() { # <short path>
  case "$1" in
    "~f/"*)
      local rest feature
      rest="${1#\~f/}"
      feature="${rest%%/*}"
      printf 'feature/%s/src/main/kotlin/tv/stationbreak/feature/%s/%s\n' "$feature" "$feature" "${rest#*/}"
      ;;
    "~ui/"*) printf 'core/ui/src/main/kotlin/tv/stationbreak/core/ui/%s\n' "${1#\~ui/}" ;;
    *) printf '%s\n' "$1" ;;
  esac
}

problems=()
listed="$(mktemp)"
rows=0
while IFS= read -r line; do
  case "$line" in "| "*) ;; *) continue ;; esac
  IFS='|' read -r _ screen fire_col port_col status checked issue _rest <<<"$line"
  screen="$(xargs <<<"$screen")"
  status="$(xargs <<<"$status")"
  checked="$(tr -d ' `' <<<"$checked")"
  case "$screen" in Screen | -*) continue ;; esac
  rows=$((rows + 1))
  [[ "$statuses" == *" $status "* ]] || problems+=("$screen: status '$status' is not one of:$statuses")
  [ "$status" = same ] || grep -q '#[0-9]' <<<"$issue" || problems+=("$screen: status '$status' needs an issue")
  if ! git -C "$fire" cat-file -e "$checked^{commit}" 2>/dev/null; then
    problems+=("$screen: Checked at '$checked' is not a Fire commit")
    continue
  fi
  paths="$(grep -o '`[^`]*`' <<<"$fire_col" | tr -d '`' || true)"
  [ -n "$paths" ] || problems+=("$screen: no Fire files")
  while IFS= read -r short; do
    [ -n "$short" ] || continue
    path="$(expand "$short")"
    echo "$path" >>"$listed"
    if ! git -C "$fire" cat-file -e "$head:$path" 2>/dev/null; then
      problems+=("$screen: $path is not on Fire main (moved or deleted; update the row)")
    elif ! git -C "$fire" diff --quiet "$checked" "$head" -- "$path"; then
      problems+=("$screen: $path changed after ${checked:0:8} (review it, update the row, set Checked at to ${head:0:8})")
    fi
  done <<<"$paths"
  for p in $(grep -o '`[^`]*`' <<<"$port_col" | tr -d '`' || true); do
    [ -e "$root/$p" ] || problems+=("$screen: port file $p does not exist")
  done
done <"$spec"
[ "$rows" -gt 0 ] || problems+=("no rows in $spec")

while IFS= read -r path; do
  grep -qxF "$path" "$listed" || problems+=("no row lists the Fire screen file $path")
done < <(git -C "$fire" grep -l '@Composable' "$head" -- "${screen_dirs[@]/%//src/main}" | sed "s|^$head:||")
rm -f "$listed"

if [ "${#problems[@]}" -gt 0 ]; then
  printf 'parity: %s\n' "${problems[@]}" >&2
  printf 'parity: %d problem(s) against Fire main %s; see docs/parity.md\n' "${#problems[@]}" "${head:0:8}" >&2
  exit 1
fi
echo "parity: $rows rows match Fire main ${head:0:8}"
