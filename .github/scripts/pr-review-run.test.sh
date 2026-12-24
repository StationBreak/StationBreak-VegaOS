#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests pr-review-run.sh against a fake `claude`. No network.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/pr-review-run.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/work/repo/.claude/agents" "$tmp/work/input"
printf -- '---\nname: x\ntools: Read\n---\n\nYou review one diff.\n' >"$tmp/work/repo/.claude/agents/pr-reviewer.md"
cat >"$tmp/bin/claude" <<'CLAUDE'
#!/usr/bin/env bash
printf '%s\n' "$@" >"$FAKE/args"
cat >"$FAKE/prompt"
while [ $# -gt 0 ]; do
  [ "$1" != --system-prompt-file ] || cp "$2" "$FAKE/system"
  shift
done
env >"$FAKE/env"
cat "$FAKE/result"
exit "$(cat "$FAKE/status")"
CLAUDE
chmod +x "$tmp/bin/claude"
export FAKE="$tmp/fake"
# Made up, and built here so that no scanner takes this file for holding a key.
token="made-up-$(printf 'k%.0s' {1..10})-0123456789-abcdefghij"
failures=0

reset() {
  rm -rf "$FAKE" "$tmp/out"
  mkdir "$FAKE"
  echo 0 >"$FAKE/status"
}
answer() { # text [is_error]
  jq -n --arg r "$1" --argjson e "${2:-false}" '{type:"result",subtype:"success",is_error:$e,result:$r}' >"$FAKE/result"
}
run() {
  status=0
  PATH="$tmp/bin:$PATH" WORK="$tmp/work" OUT="$tmp/out" CLAUDE_CODE_OAUTH_TOKEN="$token" bash "$script" >"$tmp/log" 2>&1 || status=$?
}
check() { # name command...
  local name="$1"
  shift
  if "$@"; then
    echo "ok: $name"
  else
    echo "FAIL: $name"
    cat "$tmp/log"
    failures=$((failures + 1))
  fi
}
passes() { run; check "$1" test "$status" = 0 -a -s "$tmp/out/review.md"; }
refused() { run; check "$1" test "$status" != 0 -a ! -e "$tmp/out/review.md"; }

reset; answer $'fine\nVERDICT: OK'; passes "an answer is written"
check "unchanged" test "$(cat "$tmp/out/review.md")" = $'fine\nVERDICT: OK'
check "the frontmatter is dropped" test "$(grep . "$FAKE/system")" = "You review one diff."
for flag in --strict-mcp-config --disable-slash-commands --no-session-persistence dontAsk Read,Grep,Glob; do
  check "flag $flag" grep -qx -- "$flag" "$FAKE/args"
done
check "no --bare" test "$(grep -cx -- --bare "$FAKE/args")" = 0
# -p silently ignores settings that do not parse, so they are parsed here.
settings="$(awk 'on && /^\{|^ / { print; next } on { exit } $0 == "--settings" { getline; print; on = 1 }' "$FAKE/args")"
check "reads are confined" jq 'if .disableAllHooks and .permissions.blockReadsOutsideWorkingDirectories
  and (.permissions.deny | index("Read(//proc/**)") and index("Read(//home/**)")) then empty else error("open") end' <<<"$settings"
check "CLAUDE.md files are not loaded" grep -qx CLAUDE_CODE_DISABLE_CLAUDE_MDS=1 "$FAKE/env"

reset; answer "You've hit your limit" true; refused "is_error with exit 0"
reset; answer $'fine\nVERDICT: OK'; echo 1 >"$FAKE/status"; refused "a failed exit"
reset; echo '{"subtype":"error_max_turns","is_error":false}' >"$FAKE/result"; refused "no result"
reset; echo 'not json' >"$FAKE/result"; refused "not JSON"

reset; answer "the token is $token ok"; refused "the token"
check "the token is not logged" test "$(grep -c -- "$token" "$tmp/log")" = 0
reset; answer "${token:0:12}"$'\n'"${token:12}"; refused "the token split over lines"
for prefix in "" a ab abc; do
  reset; answer "see $(printf '%s%s tail' "$prefix" "$token" | base64 | tr -d '\n')"; refused "the token in base64, offset ${#prefix}"
done
long="$(printf 'A1%.0s' {1..20})"
for shape in "sk-ant-$long" "ghp_$long" "ghs_$long" "github_pat_$long" "AKIA$(printf 'A%.0s' {1..16})" \
  "-----BEGIN RSA PRIVATE ""KEY-----" "eyJ$long.eyJ$long.sig"; do
  reset; answer "found $shape here"; refused "a credential shape: ${shape:0:8}"
done
reset; answer "sk-$long"; refused "an sk- key at the start of a line"
reset; answer "see (sk-proj-$long)"; refused "an sk- key after punctuation"
for word in task disk; do
  reset; answer "see $word-$long and $word-ant-$long"; passes "$word- is not sk-"
done
reset; answer "keys start with sk-ant- or ghp_. VERDICT: OK"; passes "a prefix alone is no credential"

[ "$failures" = 0 ] || { echo "$failures failed"; exit 1; }
