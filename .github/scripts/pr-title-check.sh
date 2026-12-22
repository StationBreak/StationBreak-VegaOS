#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Fails unless a pull request title is a Conventional Commit: `type(scope)!: summary`, with a type from the list below
# and an optional scope and `!`. The squash-merge commit takes the title (or, for a one-commit PR, that commit's
# subject), and the version bump on main reads its type, so the type must be real.
#
# WHAT names what is being checked in the error (default "The PR title").
# Usage: PR_TITLE='feat(guide): ...' bash pr-title-check.sh
set -euo pipefail

title="${PR_TITLE-}"
re='^(feat|fix|perf|refactor|docs|test|build|ci|chore|style|revert)(\([a-z0-9][a-z0-9._/-]*\))?!?: [^[:space:]].*$'
if [ -z "$title" ] || [[ "$title" == *$'\n'* ]] || ! [[ "$title" =~ $re ]]; then
  echo "${WHAT:-The PR title} must be a Conventional Commit: type(scope): summary" >&2
  echo "Types: feat fix perf refactor docs test build ci chore style revert. A '!' after the type or scope marks a breaking change." >&2
  exit 1
fi
echo "PR title ok"
