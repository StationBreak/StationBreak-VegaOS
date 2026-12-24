#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Tests pr-review-collect.sh against a fake `gh` that serves files. No network.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/pr-review-collect.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/bin" "$tmp/checkout" "$tmp/checkout/.github"
printf '# a comment\n\n/.github/          @o\n/gradle/verification-metadata.xml  @o\n' >"$tmp/checkout/.github/CODEOWNERS"
cat >"$tmp/bin/gh" <<'GH'
#!/usr/bin/env bash
args="$*"
case "$args" in
  *"application/vnd.github.diff"*"/compare/"*)
    sha="${args##*...}"
    if [ -e "$FAKE/error-$sha" ]; then cat "$FAKE/error-$sha" >&2; exit 1; fi
    cat "$FAKE/diff-$sha" 2>/dev/null || exit 1
    ;;
  "api graphql"*) cat "$FAKE/forced" ;;
  *"/comments?"*) cat "$FAKE/comments" ;;
  *"/compare/base..."*) cat "$FAKE/compare" ;;
  *"/timeline?"*) cat "$FAKE/timeline" ;;
  *"/statuses?"*)
    sha="${args%/statuses\?*}"
    cat "$FAKE/statuses-${sha##*/}" 2>/dev/null || echo '[]'
    ;;
  *"search/issues"*) cat "$FAKE/merged" ;;
  *"/pulls/7") cat "$FAKE/pull" ;;
  *"/issues/"*) cat "$FAKE/issue-${args##*/}" 2>/dev/null || { echo "gh: no (HTTP ${ISSUE_ERROR:-404})" >&2; exit 1; } ;;
  *) echo "unexpected: $args" >&2; exit 9 ;;
esac
GH
chmod +x "$tmp/bin/gh"

head="$(printf 'a%.0s' {1..40})"
old="$(printf 'b%.0s' {1..40})"
failures=0

diff_of() { # sha line-number added-text
  printf 'diff --git a/f b/f\nindex %s..%s 100644\n--- a/f\n+++ b/f\n@@ -%s,1 +%s,2 @@ fn\n a\n+%s\n' \
    "${1:0:7}" "${1:0:7}" "$2" "$2" "$3" >"$FAKE/diff-$1"
}
pull() { # jq filter over the default pull request
  jq -n --arg h "$head" '{state:"open",draft:false,head:{sha:$h},base:{sha:"base"},user:{login:"owner",type:"User"},
    author_association:"OWNER",labels:[],title:"a title",body:"Closes #5"}' | jq "$1" >"$FAKE/pull"
}
comment() { # login sha
  jq -n --arg u "$1" --arg b "Reviewed sha: $2"$'\n\nVERDICT: OK' '[{user:{login:$u},body:$b}]' >"$FAKE/comments"
}
# The hash of the head's diff, as collect.sh takes it.
hash_of_head() {
  # shellcheck source=review-common.sh
  (. "$(dirname "$script")/review-common.sh" && normalise <"$FAKE/diff-$head" | hash_change)
}
record() { # login sha [verdict] [hash, by default the head's]
  jq -n --arg u "$1" --arg d "VERDICT: ${3:-OK} sha256:${4:-$(hash_of_head)}" \
    '[{context:"pr-review",description:$d,creator:{login:$u}}]' >"$FAKE/statuses-$2"
}
review() { comment "$1" "$2"; record "$1" "$2"; }
files() { echo "{\"files\":$1}" >"$FAKE/compare"; }
# What GraphQL returns: a page per object, the head each force push replaced (null when GitHub has lost it).
forced() { # before-sha...
  jq -n '{data:{repository:{pullRequest:{timelineItems:{pageInfo:{hasNextPage:false,endCursor:null},
    nodes:[$ARGS.positional[] | {beforeCommit:(if . == "null" then null else {oid:.} end)}]}}}}}' --args "$@" >"$FAKE/forced"
}
reset() {
  export FAKE="$tmp/fake"
  rm -rf "$FAKE" "$tmp/input" "$tmp/out"
  mkdir "$FAKE"
  echo '[]' >"$FAKE/comments"
  files '[{"filename":"app/A.kt"}]'
  echo '[]' >"$FAKE/timeline"
  forced
  echo '{"total_count":0}' >"$FAKE/merged"
  echo '{"title":"issue five","body":"text"}' >"$FAKE/issue-5"
  pull .
  diff_of "$head" 1 x
}
run() {
  : >"$tmp/output"
  status=0
  (cd "$tmp/checkout" && PATH="$tmp/bin:$PATH" REPO=o/r PR=7 REVIEWER='app[bot]' INPUT="$tmp/input" OUT="$tmp/out" \
    GITHUB_OUTPUT="$tmp/output" bash "$script") >"$tmp/log" 2>&1 || status=$?
  got="exit $status"
  [ "$status" != 0 ] || got="$(tr '\n' ' ' <"$tmp/output")"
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
expect() { # name review|skip|toolarge|fail
  run
  case "$2" in
    review) check "$1" test "$got" = "review=true post=true " ;;
    skip) check "$1" test "$got" = "review=false post=false " ;;
    toolarge) check "$1" test "$got" = "review=false post=true " ;;
    fail) check "$1" test "$status" != 0 ;;
  esac
}

reset; expect "an owner's pull request" review
check "the diff, the text and the issue are gathered" grep -q "issue five" "$tmp/input/issue-5.txt"
check "the title and body" grep -q "a title" "$tmp/input/pr.txt"
check "the head is recorded" test "$(jq -r .head "$tmp/out/meta.json")" = "$head"
check "and the change" test "$(jq -r .change "$tmp/out/meta.json")" = "$(hash_of_head)"
reset; pull '.state = "closed"'; expect "a closed pull request" skip
reset; pull '.draft = true'; expect "a draft" skip
reset; pull '.user.type = "Bot"'; expect "a bot" skip
reset; pull '.user.login = "x[bot]"'; expect "a bot by name" skip
reset; pull '.author_association = "NONE"'; expect "a first-time contributor" skip
reset; pull '.author_association = "CONTRIBUTOR"'; expect "a contributor with nothing merged" skip
reset; pull '.author_association = "NONE"'; echo '{"total_count":1}' >"$FAKE/merged"; expect "an outsider with a merged pull request" review
reset; pull '.author_association = "NONE" | .labels = [{name:"ok-to-review"}]'; expect "an outsider with ok-to-review" review
reset; pull '.author_association = "MEMBER"'; expect "a member" review
reset; pull '.author_association = "COLLABORATOR"'; expect "a collaborator" review

FORCE=true; export FORCE
reset; pull '.user = {login:"renovate[bot]",type:"Bot"} | .author_association = "NONE"'; expect "a bot's, asked by hand" review
reset; pull '.author_association = "NONE"'; expect "a first-time contributor's, asked by hand" skip
unset FORCE

# The held paths are written twice: CLAUDE.md is the source.
root="$(cd "$(dirname "$script")/../.." && pwd)"
# shellcheck disable=SC2016 # the backticks are literal
in_claude="$(grep '^- Held paths wait for' "$root/CLAUDE.md" | sed 's/and the other paths.*//' | grep -o '`[^`]*`' | tr -d '`' | sed 's|/\*\*$|/|' | sort)"
# shellcheck disable=SC2016 # literal sed and grep patterns
in_script="$(sed -n '/(\["\.github\/",/,/as \$held/p' "$script" | sed 's/+ (\$owned.*//' | grep -o '"[^"]*"' | tr -d '"' | sort)"
: >"$tmp/log"
check "the held paths match CLAUDE.md's" test -n "$in_claude" -a "$in_claude" = "$in_script"

reset; review 'app[bot]' "$head"; expect "a head the App reviewed" skip
reset; review owner "$head"; expect "someone else's review does not count" review
reset; comment 'app[bot]' "$head"; expect "an App comment with no record, as if edited, does not count" review
reset; record 'app[bot]' "$head" BLOCK; expect "a record without its comment counts" skip
reset; record 'app[bot]' "$old" BLOCK; forced "$old"; diff_of "$old" 9 x; expect "an earlier record found by a force push" skip
reset; review 'app[bot]' "$old"; echo broken >"$FAKE/timeline"; expect "an unreadable timeline fails the job" fail
reset; review 'app[bot]' "$old"; diff_of "$head" 9 x; expect "the same change reviewed before a rebase" skip
reset; review 'app[bot]' "$old"; diff_of "$head" 1 y; expect "a changed diff" review
reset; record 'app[bot]' "$head"; diff_of "$head" 1 'x and much more'; expect "the head reviewed as a smaller change" review
reset; record 'app[bot]' "$head" BLOCK; diff_of "$head" 1 y; expect "a BLOCK on the head, whatever the change" skip
reset; record 'app[bot]' "$old" BLOCK none; comment 'app[bot]' "$old"; expect "an earlier too-large BLOCK" skip
reset; jq -n '[{context:"pr-review",description:"VERDICT: OK",creator:{login:"app[bot]"}}]' >"$FAKE/statuses-$head"; expect "a record without a hash" review
reset; review 'app[bot]' "$head"; FORCE=true; export FORCE; expect "asked by hand" review; unset FORCE

reset; files '[{"filename":"app/A.kt"},{"filename":"CLAUDE.md"},{"filename":"docs/x","previous_filename":".github/y"},{"filename":"gradle/verification-metadata.xml"},{"filename":"scripts/pre-push-check.test.sh"}]'
expect "held paths" review
check "the held ones, old names too" test "$(tr '\n' ' ' <"$tmp/input/held-paths.txt")" = ".github/y CLAUDE.md gradle/verification-metadata.xml "
# CODEOWNERS' dir/** holds everything under dir, and nothing beside it.
cp "$tmp/checkout/.github/CODEOWNERS" "$tmp/codeowners"
printf '/native/**  @o\n/app/vendor/**  @o\n' >>"$tmp/checkout/.github/CODEOWNERS"
reset; files '[{"filename":"native/a/b.cpp"},{"filename":"nativex/c"},{"filename":"app/vendor/d.tgz"},{"filename":"app/e","previous_filename":"native/f"},{"filename":"app/vendored"}]'
expect "held /** paths" review
check "everything under them" test "$(tr '\n' ' ' <"$tmp/input/held-paths.txt")" = "app/vendor/d.tgz native/a/b.cpp native/f "
mv "$tmp/codeowners" "$tmp/checkout/.github/CODEOWNERS"
reset; jq -n '{files: [range(300) | {filename: "a/\(.)"}]}' >"$FAKE/compare"; run
check "300 files count as held" grep -q "300 or more" "$tmp/input/held-paths.txt"
reset; jq -n '{files: [range(299) | {filename: "a/\(.)"}]}' >"$FAKE/compare"; run
check "299 do not" test ! -s "$tmp/input/held-paths.txt"
reset; echo '{}' >"$FAKE/compare"; expect "no file list fails the job" fail

reset; pull '.body = "fixes #1, Addresses: #2 closes o/x#9 Closes #x\nresolved #3 fixes #4 closes #1"'
for n in 1 2 4; do echo '{"title":"t","body":null}' >"$FAKE/issue-$n"; done
expect "several issues, one missing" review
check "the first three of this repository, a missing one left out" test "$(cd "$tmp/input" && echo issue*)" = "issue-1.txt issue-2.txt"

reset; rm "$FAKE/issue-5"; export ISSUE_ERROR=410; expect "a deleted issue" review
reset; rm "$FAKE/issue-5"; export ISSUE_ERROR=502; expect "any other issue error fails the job" fail; unset ISSUE_ERROR

reset; export MAX_DIFF_BYTES=10; expect "a diff over the cap" toolarge; unset MAX_DIFF_BYTES
check "it is a BLOCK" test "$(tail -1 "$tmp/out/review.md")" = "VERDICT: BLOCK"
check "of no hash" test "$(jq -r .change "$tmp/out/meta.json")" = none
reset; echo "gh: Sorry, the diff is too large (HTTP 406)" >"$FAKE/error-$head"; expect "a diff GitHub will not serve" toolarge
check "that is a BLOCK too" test "$(tail -1 "$tmp/out/review.md")" = "VERDICT: BLOCK"
reset; echo "gh: Server Error (HTTP 502)" >"$FAKE/error-$head"; expect "any other error fails the job" fail
reset; : >"$FAKE/diff-$head"; expect "an empty diff fails the job" fail

[ "$failures" = 0 ] || { echo "$failures failed"; exit 1; }
