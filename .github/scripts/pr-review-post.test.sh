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
  "api -X POST repos/o/r/issues/7/comments "*) what=comment ;;
  "api -X PATCH repos/o/r/issues/comments/"*) what=edit ;;
  "api -X POST"*"/labels"*) what=label ;;
  *"/statuses?"*) what=read-statuses ;;
  "api graphql"*) what=read-forced ;;
  "api --paginate "*"/comments?"*) what=read-comments ;;
  *"/timeline?"*) what=read-timeline ;;
  *"/compare/"*) echo "diff --git a/f b/f"; exit ;;
  *"/pulls/7") cat "$FAKE/pull"; exit ;;
  *) echo "unexpected: $args" >&2; exit 9 ;;
esac
[ "$what" != "${FAIL_AT:-}" ] || exit 1
[[ "$what" == read-* ]] || echo "$what $GH_TOKEN" >>"$FAKE/writes"
[ "$what" != record ] || echo "$args" >>"$FAKE/record-args"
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
  comment | edit)
    # FAKE/body is the comment last written, FAKE/comments all of them.
    cp "${args##*body=@}" "$FAKE/body"
    [ -e "$FAKE/comments" ] || echo '[]' >"$FAKE/comments"
    if [ "$what" = comment ]; then
      jq --rawfile b "$FAKE/body" '. + [{id:(([.[].id] | max // 100) + 1),user:{login:"app[bot]"},body:$b}]' \
        "$FAKE/comments" >"$FAKE/next"
    else
      id="${args#*issues/comments/}"
      jq --rawfile b "$FAKE/body" --argjson id "${id%% *}" \
        'if any(.[]; .id == $id) then map(if .id == $id then .body = $b else . end) else error("no such comment") end' \
        "$FAKE/comments" >"$FAKE/next" || exit 1
    fi
    mv "$FAKE/next" "$FAKE/comments"
    ;;
  label) echo "$args" >>"$FAKE/labels" ;;
  read-statuses)
    sha="${args%/statuses\?*}"
    cat "$FAKE/records-${sha##*/}" 2>/dev/null || echo '[]'
    ;;
  # A page for each comment, so that a reader has to join them.
  read-comments) jq -c 'if length == 0 then . else .[] | [.] end' "$FAKE/comments" 2>/dev/null || echo '[]' ;;
  read-forced) echo '{"data":{"repository":{"pullRequest":{"timelineItems":{"nodes":[]}}}}}' ;;
  *) echo '[]' ;;
esac
GH
chmod +x "$tmp/bin/gh"
export FAKE="$tmp/fake"
# Real CI sets these.
unset GITHUB_STEP_SUMMARY GITHUB_RUN_ID GITHUB_SERVER_URL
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
  PATH="$tmp/bin:$PATH" GITHUB_STEP_SUMMARY="${summary-$FAKE/summary}" REPO=o/r PR=7 OUT="$tmp/out" REVIEWER='app[bot]' GH_TOKEN=read APP_TOKEN=app \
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
comments() { jq length "$FAKE/comments" 2>/dev/null || echo 0; }
comment_body() { jq -r --argjson i "$1" '.[$i].body' "$FAKE/comments"; }
last_line() { awk 'NF { line = $0 } END { print line }'; }
seed() { # id login body
  [ -e "$FAKE/comments" ] || echo '[]' >"$FAKE/comments"
  jq --argjson id "$1" --arg u "$2" --arg b "$3" '. + [{id:$id,user:{login:$u},body:$b}]' "$FAKE/comments" >"$FAKE/next"
  mv "$FAKE/next" "$FAKE/comments"
}
body_of() { jq -r --argjson id "$1" '.[] | select(.id == $id) | .body' "$FAKE/comments"; }
expect() { # name answer verdict status
  reset; answer "$2"; post
  check "$1: recorded" test "$status:$(record_now)" = "0:VERDICT: $3 sha256:$change"
  check "$1: the summary's last line" test "$(tail -1 "$FAKE/summary" 2>/dev/null)" = "VERDICT: $3"
  if [ "$3" = OK ]; then
    check "$1: no comment on a fresh PR" test "$(comments)" = 0
  else
    check "$1: the comment's last line" test "$(tail -1 "$FAKE/body" 2>/dev/null)" = "VERDICT: $3"
  fi
  check "$1: review-verdict" test "$(verdict_now)" = "$4"
  if [ "$3" = BLOCK ]; then
    check "$1: labelled" grep -q "needs-phil" "$FAKE/labels"
  else
    check "$1: not labelled" test ! -e "$FAKE/labels"
  fi
}

expect "OK" $'fine\nVERDICT: OK' OK success
check "the first line" test "$(head -1 "$FAKE/summary")" = "Reviewed sha: $head"
check "in order, all as the App" test "$(writes)" = "record app verdict app "
check "the log holds the review" grep -qx "fine" "$tmp/log"
check "and says there is no comment" grep -qx "no comment: OK" "$tmp/log"
expect "CONCERN, with blank lines after" $'fine\nVERDICT: CONCERN\n\n  \n' CONCERN success
check "in order with a comment, all as the App" test "$(writes)" = "record app comment app verdict app "
check "the comment's first line" test "$(head -1 "$FAKE/body")" = "Reviewed sha: $head"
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
# An OK writes a comment only as an edit.
reset; answer "VERDICT: CONCERN"; FAIL_AT=comment post
check "a CONCERN that fails at the comment sets no pass" test "$status" != 0 -a ! -e "$FAKE/verdicts"
for verdict in OK CONCERN; do
  reset; answer "VERDICT: $verdict"; FAIL_AT=read-comments post
  check "an $verdict that fails at the lookup sets no pass" test "$status:$(writes)" = "1:record app "
  reset; seed 5 'app[bot]' "Reviewed sha: $other"$'\n\nVERDICT: CONCERN'; answer "VERDICT: $verdict"; FAIL_AT=edit post
  check "an $verdict that fails at the edit sets no pass" test "$status:$(writes)" = "1:record app "
done

reset; answer $'one\nVERDICT: CONCERN'; post; answer $'two\nVERDICT: CONCERN'; post
check "a second CONCERN edits the comment" test "$status:$(comments):$(writes)" = \
  "0:1:record app comment app verdict app record app edit app verdict app "
check "to the new review" grep -qx "two" "$FAKE/body"
check "and says so" grep -qx "edited: CONCERN" "$tmp/log"
answer $'three\nVERDICT: OK'; post
check "an OK after it edits it too" test "$status:$(comments):$(comment_body 0 | last_line)" = "0:1:VERDICT: OK"
answer $'four\nVERDICT: CONCERN'; post
check "and a later CONCERN edits that one" test "$status:$(comments):$(comment_body 0 | last_line)" = "0:1:VERDICT: CONCERN"

reset; answer $'one\nVERDICT: CONCERN'; post; first="$(comment_body 0)"; answer $'bad\nVERDICT: BLOCK'; post
check "a BLOCK after a CONCERN is a new comment" test "$status:$(comments):$(comment_body 1 | last_line)" = "0:2:VERDICT: BLOCK"
check "and the CONCERN one is untouched" test "$(comment_body 0)" = "$first"
reset; answer $'bad\nVERDICT: BLOCK'; post; first="$(comment_body 0)"; answer "VERDICT: CONCERN"; post
check "a CONCERN after a BLOCK is a new comment" test "$status:$(comments)" = "0:2"
check "and the BLOCK is not edited" test "$(comment_body 0)" = "$first"
reset; answer "VERDICT: BLOCK"; post; answer "VERDICT: BLOCK"; post
check "a second BLOCK is a new comment too" test "$status:$(comments)" = "0:2"
reset; seed 5 'app[bot]' "Reviewed sha: $other"$'\r\n\r\nVERDICT: BLOCK\r\n\r\n'; answer "VERDICT: OK"; post
check "a BLOCK with CRLF and blank lines is not edited" test "$status:$(writes)" = "0:record app verdict app "

reset
seed 5 someone "Reviewed sha: $other"$'\n\nVERDICT: CONCERN'
seed 6 'app[bot]' "A note, not a review"
answer "VERDICT: CONCERN"; post
check "others' lookalikes and the App's other comments are never edited" test "$status:$(comments):$(writes)" = \
  "0:3:record app comment app verdict app "
check "another user's is as it was" test "$(body_of 5)" = "Reviewed sha: $other"$'\n\nVERDICT: CONCERN'

reset
seed 5 'app[bot]' "Reviewed sha: $other"$'\n\nold\nVERDICT: CONCERN'
seed 6 'app[bot]' "Reviewed sha: $other"$'\n\nnewer\nVERDICT: OK'
seed 7 'app[bot]' "Reviewed sha: $other"$'\n\nVERDICT: BLOCK'
seed 8 someone "Reviewed sha: $other"$'\n\nVERDICT: CONCERN'
answer $'now\nVERDICT: CONCERN'; post
check "the newest ordinary one is edited" test "$status:$(comments):$(body_of 6 | grep -cx now)" = "0:4:1"
check "and only that one" test "$(body_of 5 | grep -cx old):$(body_of 7 | last_line):$(body_of 8 | grep -cx now)" = "1:VERDICT: BLOCK:0"

reset; answer $'::error::x\n::set-env name=A::b\nVERDICT: OK'; post
stop="$(sed -n 's/^::stop-commands::\([0-9a-f]\{32\}\)$/\1/p' "$tmp/log")"
inside() { awk -v t="$stop" '$0 == "::stop-commands::" t { on = 1; next } $0 == "::" t "::" { on = 0 } on' "$tmp/log"; }
check "workflow commands are stopped" test -n "$stop"
check "and started again, on a line of its own" grep -qx "::$stop::" "$tmp/log"
check "the review's commands are between" test "$(inside | grep -c -e '^::error::x$' -e '^::set-env ')" = 2
check "and nowhere else" test "$(grep -c -e '::error::x' -e '::set-env' "$tmp/log")" = 2
first="$stop"
post
check "a new token each run" test "$(grep -c "$first" "$tmp/log")" = 0

reset; answer "VERDICT: OK"; summary="" post
check "without a job summary" test "$status:$(verdict_now)" = "0:success"
reset; answer "VERDICT: BLOCK"; pull "$other"; summary="$tmp" post
check "a summary that cannot be written stops nothing" test "$status:$(writes)" = "0:record app comment app label app verdict app "

reset; answer "VERDICT: OK"; GITHUB_SERVER_URL=https://github.example GITHUB_RUN_ID=42 post
check "the record links to the run" grep -qF -- "-f target_url=https://github.example/o/r/actions/runs/42 -f description=" "$FAKE/record-args"
check "and its description is as before" test "$(record_now)" = "VERDICT: OK sha256:$change"
reset; answer "VERDICT: OK"; post
check "without a run, no link" test "$status:$(grep -c target_url "$FAKE/record-args")" = "0:0"
reset; answer "VERDICT: OK"; GITHUB_RUN_ID=42 post
check "nor with only half of one" test "$status:$(grep -c target_url "$FAKE/record-args")" = "0:0"

reset; answer $'a `````` run\n``` three\nVERDICT: CONCERN'; post
check "the fence is longer than any run inside" test "$(grep -cx '```````' "$FAKE/body")" = 2
reset; answer $'VERDICT: CONCERN'; post
check "at least four backticks" test "$(grep -cx '````' "$FAKE/body")" = 2

reset; answer $'VERDICT: CONCERN'; jq '.held = ["CLAUDE.md", ".github/a`b\n@x"]' "$tmp/out/meta.json" >"$tmp/m" && mv "$tmp/m" "$tmp/out/meta.json"; post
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
reset; answer "VERDICT: CONCERN"; pull "$head" release; post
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
