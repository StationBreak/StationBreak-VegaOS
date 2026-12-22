#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Claude PreToolUse hook (matcher: Bash). Denies git push/commit with --no-verify, git commit with -n, git -c core.hooksPath=...,
# --config-env core.hooksPath, GIT_CONFIG_* environment variables, and git config writes to core.hooksPath.
# Reads the tool JSON on stdin (no jq); deny = exit 2 with the reason on stderr.
# shortcut: a quoted "-n" inside a commit message also trips it; reword the message.
# This hook is a speed bump, not a security boundary: a determined shell can get around any text match.
# The server-side gates (CI, required checks, rulesets) are the boundary.
set -euo pipefail

json="$(cat)"
# The command string ends at the first unescaped quote, so a trailing "description" field is not read as command.
cmd="$(printf '%s\n' "$json" | sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\(\([^"\\]\|\\.\)*\)".*/\1/p' | head -n 1)"
# Malformed JSON: inspect the whole rest of the line rather than nothing.
[ -n "$cmd" ] || cmd="$(printf '%s\n' "$json" | sed -n 's/.*"command"[[:space:]]*:[[:space:]]*"\(.*\)/\1/p' | head -n 1)"
# One command per line: split on ; & | and the JSON newline escape.
segments="$(printf '%s\n' "$cmd" | sed 's/\\n/\n/g; s/\\t/ /g; s/\\r/ /g; s/[;&|]/\n/g')"
boundary='(^|[^[:alnum:]_.-])'
git_re="${boundary}git([^[:alnum:]_-]|\$)"

deny() { echo "blocked: $1. Never skip the pre-push gate; see CLAUDE.md." >&2; exit 2; }

while IFS= read -r raw; do
  # Quotes, backslashes (JSON escapes) and backticks removed, so "git", $(git ...) and bash -c "git ..." read as plain words.
  seg="$(printf '%s\n' "$raw" | tr -d "'\"\\\\\`")"
  has() { printf '%s\n' "$seg" | grep -Eiq -- "$1"; }
  if has "${boundary}GIT_CONFIG_[A-Z0-9_]*="; then
    deny "a GIT_CONFIG_* variable (it can set core.hooksPath behind the hook's back)"
  fi
  has "$git_re" || continue
  if has '(^|[[:space:]])(push|commit)([[:space:]]|$)' && has '--no-ver(i(f(y)?)?)?([^[:alnum:]-]|$)'; then
    deny "--no-verify on git push or git commit"
  fi
  if has '#' && has 'hookspath'; then deny "a comment next to core.hooksPath"; fi
  if has 'hookspath'; then
    # Only a plain read of the value is allowed; anything else mentioning hooksPath (-c, --config-env, config writes, comments) is denied.
    has '^[[:space:]]*git[[:space:]]+config[[:space:]]+(--get|--get-all|get)[[:space:]]+core\.hookspath[[:space:]]*$' || deny "core.hooksPath on a git command"
  fi
  if has '(^|[[:space:]])commit([[:space:]]|$)' && has '(^|[[:space:]])-[a-zA-Z]*n'; then
    deny "-n (no-verify) on git commit"
  fi
done <<<"$segments"
exit 0
