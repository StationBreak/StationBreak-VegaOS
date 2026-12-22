#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Claude PreToolUse hook (matcher: Bash). Denies git push/commit with --no-verify, git commit with -n, git -c core.hooksPath=...,
# --config-env core.hooksPath, GIT_CONFIG_* environment variables, and git config writes to core.hooksPath other than
# `git config core.hooksPath .githooks`, which switches the gate on.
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
# Undo the JSON escapes, join backslash-newlines, and drop redirections such as 2>&1, whose & is not a separator.
text="$(printf '%s\n' "$cmd" | awk '{
  s = $0; out = ""
  while (match(s, /\\./)) {
    c = substr(s, RSTART + 1, 1)
    out = out substr(s, 1, RSTART - 1) (c == "n" ? "\n" : c == "t" || c == "r" ? " " : c)
    s = substr(s, RSTART + 2)
  }
  print out s
}')"
text="${text//\\$'\n'/ }"
text="$(printf '%s\n' "$text" | sed -E 's/[0-9]*>&[0-9-]*/ /g; s/&>/ /g')"
# The same text with heredoc bodies dropped and each quoted string replaced by Q, so a ; or a newline inside a
# message cannot separate a flag from its git command.
unquoted="$(printf '%s\n' "$text" | sed 's/<<<//g' | awk '
  end != "" { t = $0; gsub(/^[ \t]+|[ \t]+$/, "", t); if (t == end) end = ""; next }
  { print }
  match($0, /<<-?[ \t]*["\047]?[A-Za-z_][A-Za-z0-9_]*/) {
    end = substr($0, RSTART, RLENGTH); sub(/^<<-?[ \t]*["\047]?/, "", end)
  }
' | awk '
  { buf = buf $0 "\n" }
  END {
    n = length(buf)
    for (i = 1; i <= n; i++) {
      c = substr(buf, i, 1)
      if (c == "\\") { out = out substr(buf, ++i, 1); continue }
      if (c == "\"" || c == "\047") {
        for (j = i + 1; j <= n; j++) {
          d = substr(buf, j, 1)
          if (c == "\"" && d == "\\") j++
          else if (d == c) break
        }
        if (j <= n) { out = out "Q"; i = j; continue }
      }
      out = out c
    }
    printf "%s", out
  }')"
# One command per line. Both texts are checked: the first still sees inside bash -c "...".
segments="$(printf '%s\n%s\n' "$text" "$unquoted" | tr ';&|' '\n\n\n')"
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
    # Only a plain read, and setting it to exactly .githooks, are allowed; anything else mentioning hooksPath (-c,
    # --config-env, other config writes, comments) is denied.
    has '^[[:space:]]*git[[:space:]]+config[[:space:]]+(--get|--get-all|get)[[:space:]]+core\.hookspath[[:space:]]*$' \
      || printf '%s\n' "$seg" | grep -Eq '^[[:space:]]*git[[:space:]]+config[[:space:]]+core\.(hooksPath|hookspath)[[:space:]]+\.githooks[[:space:]]*$' \
      || deny "core.hooksPath on a git command"
  fi
  if has '(^|[[:space:]])commit([[:space:]]|$)' && has '(^|[[:space:]])-[a-zA-Z]*n'; then
    deny "-n (no-verify) on git commit"
  fi
done <<<"$segments"
exit 0
