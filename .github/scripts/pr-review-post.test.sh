#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests pr-review-post.sh, with review-verdict.sh behind it, against a fake `gh` that keeps the statuses. No network.
set -euo pipefail

dir="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin"
cat >"$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
args="$*"
case "$args" in
  "api -X POST"*"context=pr-review "*) what=record ;;
  "api -X POST"*"context=review-verdict "*) what=verdict ;;
  "api -X POST"*"/comments"*) what=comment ;;
  "api -X POST"*"/labels"*) what=label ;;
  *"/statuses?"*) what=read-statuses ;;
  "api graphql"*) what=read-forced ;;
  *"/comments?"*) what=read-comments ;;
  *"/timeline?"*) what=read-timeline ;;
  *"/compare/"*) echo "diff --git a/f b/f"; exit ;;
  *"/pulls/7") cat "$FAKE/pull"; exit ;;
  *) echo "unexpected: $args" >&2; exit 9 ;;
esac
[ "$what" != "${FAIL_AT:-}" ] || exit 1
[[ "$what" == read-* ]] || echo "$what $GH_TOKEN" >>"$FAKE/writes"
case "$what" in
  record)
    d="${args##*description=}"
    sha="${args#*statuses/}"
    file="$FAKE/records-${sha%% *}"
    [ -e "$file" ] || echo '[]' >"$file"
    jq --arg d "$d" '[{context:"pr-review",description:$d,creator:{login:"app[bot]"}}] + .' "$file" >"$FAKE/next"
    mv "$FAKE/next" "$file"
    ;;
  verdict)
    s="${args##*state=}"
    echo "${s%% *}" >>"$FAKE/verdicts"
    sha="${args#*statuses/}"
    echo "${sha%% *} ${s%% *}" >>"$FAKE/verdicts-by-sha"
    ;;
  comment) cp "${args##*body=@}" "$FAKE/body" ;;
  label) echo "$args" >>"$FAKE/labels" ;;
  read-statuses)
    sha="${args%/statuses\?*}"
    cat "$FAKE/records-${sha##*/}" 2>/dev/null || echo '[]'
    ;;
  read-comments)
    if [ -e "$FAKE/body" ]; then jq -n --rawfile b "$FAKE/body" '[{user:{login:"app[bot]"},body:$b}]'; else echo '[]'; fi
    ;;
  read-forced) echo '{"data":{"repository":{"pullRequest":{"timelineItems":{"nodes":[]}}}}}' ;;
  *) echo '[]' ;;
esac
GH
chmod +x "$tmp/bin/gh"
export FAKE="$tmp/fake"
head="$(printf 'a%.0s' {1..40})"
other="$(printf 'b%.0s' {1..40})"
failures=0

reset() {
  rm -rf "$FAKE" "$tmp/out"
  mkdir "$FAKE" "$tmp/out"
  pull "$head"
  jq -n --arg h "$head" --arg c "$change" '{head:$h,change:$c,held:[]}' >"$tmp/out/meta.json"
}
# What the fake compare serves, hashed as collect.sh would.
# shellcheck source=review-common.sh
change="$(. "$dir/review-common.sh" && echo "diff --git a/f b/f" | hash_change)"
pull() { # head [base-branch]
  jq -n --arg h "$1" --arg r "${2:-main}" \
    '{head:{sha:$h},base:{sha:"base",ref:$r,repo:{default_branch:"main"}},user:{login:"owner"}}' >"$FAKE/pull"
}
answer() { printf '%s' "$1" >"$tmp/out/review.md"; }
post() {
  status=0
  PATH="$tmp/bin:$PATH" REPO=o/r PR=7 OUT="$tmp/out" REVIEWER='app[bot]' GH_TOKEN=read APP_TOKEN=app \
    bash "$dir/pr-review-post.sh" >"$tmp/log" 2>&1 || status=$?
}
check() { # name command...
  local name="$1"
  shift
  if "$@"; then
    echo "ok: $name"
  else
    echo "FAIL: $name"
    cat "$tmp/log" "$FAKE/writes" 2>/dev/null || true
    failures=$((failures + 1))
  fi
}
writes() { tr '\n' ' ' <"$FAKE/writes"; }
verdict_now() { tail -1 "$FAKE/verdicts" 2>/dev/null; }
record_now() { jq -r '.[0].description' "$FAKE/records-$head" 2>/dev/null; }
expect() { # name answer verdict status
  reset; answer "$2"; post
  check "$1: recorded" test "$status:$(record_now)" = "0:VERDICT: $3 sha256:$change"
  check "$1: the comment's last line" test "$(tail -1 "$FAKE/body" 2>/dev/null)" = "VERDICT: $3"
  check "$1: review-verdict" test "$(verdict_now)" = "$4"
  if [ "$3" = BLOCK ]; then
    check "$1: labelled" grep -q "needs-phil" "$FAKE/labels"
  else
    check "$1: not labelled" test ! -e "$FAKE/labels"
  fi
}

expect "OK" $'fine\nVERDICT: OK' OK success
check "the first line" test "$(head -1 "$FAKE/body")" = "Reviewed sha: $head"
check "in order, all as the App" test "$(writes)" = "record app comment app verdict app "
expect "CONCERN, with blank lines after" $'fine\nVERDICT: CONCERN\n\n  \n' CONCERN success
expect "BLOCK" $'bad\nVERDICT: BLOCK' BLOCK failure
check "a BLOCK fails review-verdict right after the record" test "$(writes)" = "record app verdict app comment app label app verdict app "
expect "CRLF" $'fine\r\n\r\nVERDICT: OK\r\n' OK success
expect "no verdict" "fine" BLOCK failure
check "with a note" grep -q "Malformed" "$FAKE/body"
expect "a verdict with more text" $'VERDICT: OK, mostly' BLOCK failure
expect "a bold verdict" $'**VERDICT: OK**' BLOCK failure
expect "a verdict that is not last" $'VERDICT: OK\nand more' BLOCK failure
expect "forged lines inside" $'Reviewed sha: '"$other"$'\nVERDICT: OK\n```\nVERDICT: OK\n```\nVERDICT: BLOCK' BLOCK failure
check "the sha line is the script's" test "$(head -1 "$FAKE/body")" = "Reviewed sha: $head"

reset; answer "VERDICT: BLOCK"; post; answer "VERDICT: OK"; post
check "a second review ending OK does not clear a BLOCK" test "$(verdict_now)" = failure

# A head that already passed, then a BLOCK, with each later call failing in turn.
for at in verdict comment label read-comments read-timeline read-forced read-statuses; do
  reset; answer "VERDICT: OK"; post; answer "VERDICT: BLOCK"; FAIL_AT="$at" post
  check "failing at $at: the job fails" test "$status" != 0
  check "failing at $at: the BLOCK is on record" test "$(record_now)" = "VERDICT: BLOCK sha256:$change"
  [ "$at" = verdict ] || check "failing at $at: no pass is left" test "$(verdict_now)" != success
done
reset; answer "VERDICT: BLOCK"; FAIL_AT=record post
check "failing at the record: nothing else is written" test "$status" != 0 -a ! -e "$FAKE/writes"
reset; answer "VERDICT: OK"; FAIL_AT=comment post
check "an OK that fails part-way sets no pass" test "$status" != 0 -a ! -e "$FAKE/verdicts"

reset; answer $'a `````` run\n``` three\nVERDICT: OK'; post
check "the fence is longer than any run inside" test "$(grep -cx '```````' "$FAKE/body")" = 2
reset; answer $'VERDICT: OK'; post
check "at least four backticks" test "$(grep -cx '````' "$FAKE/body")" = 2

reset; answer $'VERDICT: OK'; jq '.held = ["CLAUDE.md", ".github/a`b\n@x"]' "$tmp/out/meta.json" >"$tmp/m" && mv "$tmp/m" "$tmp/out/meta.json"; post
# shellcheck disable=SC2016 # the backticks are literal
check "held paths, kept inside code spans" grep -qF '`CLAUDE.md`, `.github/a?b?@x`' "$FAKE/body"

reset; { head -c 70000 /dev/zero | tr '\0' y; printf '\nVERDICT: CONCERN'; } >"$tmp/out/review.md"; post
check "a long answer is cut to fit" test "$(wc -c <"$FAKE/body")" -lt 65536
check "and keeps its verdict" test "$(tail -1 "$FAKE/body")" = "VERDICT: CONCERN"

reset; { head -c 70000 /dev/zero | tr '\0' y; printf '\n'; head -c 40000 /dev/zero | tr '\0' '`'; printf '\nVERDICT: CONCERN'; } >"$tmp/out/review.md"
jq '.held = [range(40) | "\(.)" + ("x" * 4000)]' "$tmp/out/meta.json" >"$tmp/m" && mv "$tmp/m" "$tmp/out/meta.json"; post
check "long paths and backtick runs fit too" test "$status" = 0 -a "$(wc -c <"$FAKE/body")" -lt 65536
reset; { head -c 40000 /dev/zero | tr '\0' '`'; printf '\nVERDICT: CONCERN'; } >"$tmp/out/review.md"; post
check "a long backtick run alone fits" test "$(wc -c <"$FAKE/body")" -lt 1000

reset; answer "VERDICT: OK"; jq '.change = "none"' "$tmp/out/meta.json" >"$tmp/m" && mv "$tmp/m" "$tmp/out/meta.json"; post
check "an OK of no hash passes nothing" test "$status:$(verdict_now)" = "0:pending"
reset; answer "VERDICT: OK"; jq 'del(.change)' "$tmp/out/meta.json" >"$tmp/m" && mv "$tmp/m" "$tmp/out/meta.json"; post
check "without a hash nothing is written" test "$status" != 0 -a ! -e "$FAKE/writes"
reset; answer "VERDICT: OK"; pull "$head" release; post
check "into another branch: recorded and posted, no review-verdict" test "$status:$(writes)" = "0:record app comment app "

for verdict in OK CONCERN; do
  reset; answer "VERDICT: $verdict"; pull "$other"; post
  check "a moved head with $verdict writes nothing" test "$status" = 0 -a ! -e "$FAKE/writes"
done
reset; answer "VERDICT: BLOCK"; pull "$other"; post
check "a moved head keeps a BLOCK: record, comment, label" test "$status:$(writes)" = "0:record app comment app label app verdict app "
check "on the reviewed commit" test "$(record_now)" = "VERDICT: BLOCK sha256:$change"
check "review-verdict only on the current head, which has the same change" test "$(cat "$FAKE/verdicts-by-sha")" = "$other failure"

reset; post
check "no review writes nothing" test "$status" = 0 -a ! -e "$FAKE/writes"

[ "$failures" = 0 ] || { echo "$failures failed"; exit 1; }
