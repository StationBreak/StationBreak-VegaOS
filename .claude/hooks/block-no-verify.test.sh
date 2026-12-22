#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests block-no-verify.sh with the JSON Claude Code sends it. No network.
set -euo pipefail

hook="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/block-no-verify.sh"
failures=0

expect() { # <exit status> <command>
  local json="$2" rc=0
  json="${json//\\/\\\\}"
  json="${json//\"/\\\"}"
  json="${json//$'\n'/\\n}"
  printf '{"tool_name":"Bash","tool_input":{"command":"%s","description":"d"}}\n' "$json" | bash "$hook" 2>/dev/null || rc=$?
  if [ "$rc" -eq "$1" ]; then echo "ok   $1 ${2//$'\n'/\\n}"; else echo "FAIL want $1 got $rc: ${2//$'\n'/\\n}"; failures=$((failures + 1)); fi
}
deny() { expect 2 "$1"; }
allow() { expect 0 "$1"; }

deny 'git push --no-verify'
deny 'git commit -n -m x'
deny 'git commit -anm x'
deny 'bash -c "git commit -n -m x"'
deny 'git -c core.hooksPath=/dev/null commit -m x'
deny 'GIT_CONFIG_COUNT=1 git push'
deny 'git commit -m "a; b" --no-verify'
deny 'git commit -m "a & b | c" -n'
deny 'git commit -m "first
second" -n'
deny "git commit -m \"\$(cat <<'EOF'
it's a \"message\"; really
EOF
)\" -n"
deny 'git push \
  --no-verify'
deny 'git commit -m x \
  -n'
deny 'git push 2>&1 --no-verify'
deny 'git commit &>log -n'
deny 'git config core.hooksPath /dev/null'
deny 'git config core.hooksPath .githooks/none'
deny 'git config core.hooksPath .GITHOOKS'
deny 'git config --global core.hooksPath .githooks'
deny 'git config --unset core.hooksPath'

allow 'git config core.hooksPath .githooks'
allow 'git config core.hooksPath .githooks 2>&1 && git push origin x'
allow 'git config --get core.hooksPath'
allow 'git push origin x'
allow 'git push 2>&1 | tail -n 3'
allow 'git commit -s -m "fix: a; b & c"'
allow "git commit -m \"\$(cat <<'EOF'
fix: a message; on two
lines
EOF
)\" && git log --oneline | head -n 1"
allow 'git commit -m x; sed -n 1p file'
allow 'git log -n 5'

if [ "$failures" -ne 0 ]; then echo "$failures check(s) failed"; exit 1; fi
