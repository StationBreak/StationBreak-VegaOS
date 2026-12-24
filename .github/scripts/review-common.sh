# shellcheck shell=bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Sourced by review-verdict.sh and pr-review-collect.sh, so both agree on what a change is and which reviews count.
# Needs REPO and PR; change() also needs base (the pull request's base sha).
#
# With the review App, the record of a review is a commit status of context `pr-review` that the App puts on the reviewed
# commit, described `VERDICT: <verdict> sha256:<hash of the reviewed change>`. Statuses cannot be edited or deleted and
# carry their creator, unlike a comment, which anyone with write access can rewrite while it still shows the App as its
# author. The hash is there because a status belongs to a commit, and the same commit is a different change against
# another base: a pass for a small diff must not count for a larger one. A change too large to review is `sha256:none`.
#
# Callers use these in $(...), where errexit is off: every command that can fail says `|| return 1`.

# normalise: a diff without what a rebase moves, line numbers and blob ids. A binary file keeps its blob ids, as the
# diff does not show its content.
normalise() {
  awk '/^index [0-9a-f]+\.\.[0-9a-f]+/ { ids = $0; next }
    /^(Binary files |GIT binary patch)/ { print ids }
    /^@@ -[0-9,]+ \+[0-9,]+ @@/ { print "@@"; next }
    { print }'
}

# change <sha>: the change a commit makes, normalised. Fails when GitHub will not serve the diff (an error, or one that
# is too large).
# shellcheck disable=SC2154 # base is the caller's
change() {
  local diff
  diff="$(gh api -H 'Accept: application/vnd.github.diff' "repos/$REPO/compare/$base...$1")" || return 1
  [ -n "$diff" ] || return 1
  normalise <<<"$diff"
}

# hash_change: the sha256 of a normalised change on stdin. Trailing newlines do not count.
hash_change() {
  local text sum
  text="$(cat)" || return 1
  sum="$(printf '%s' "$text" | sha256sum)" || return 1
  echo "${sum%% *}"
}

# records <app-login> <head>: a "sha verdict hash" line for each review the App recorded, on the head and on earlier commits.
# The App's comments and the pull request's history only say WHICH earlier commits to ask about.
records() {
  local commented listed forced sha
  commented="$(gh api --paginate "repos/$REPO/issues/$PR/comments?per_page=100" | jq -rs --arg me "$1" '
    add // [] | .[] | select(.user.login == $me) | (.body // "") | split("\n")[]
    | capture("^Reviewed sha: (?<sha>[0-9a-f]{40})\r?$").sha')" || return 1
  # REST lists the pull request's commits and the commits of GitHub reviews.
  listed="$(gh api --paginate "repos/$REPO/issues/$PR/timeline?per_page=100" | jq -rs '
    add // [] | .[]
    | if .event == "committed" then .sha elif .event == "reviewed" then .commit_id else empty end
    | strings | select(test("^[0-9a-f]{40}$"))')" || return 1
  # The heads a force push replaced come from GraphQL only: REST's event names the new head.
  # shellcheck disable=SC2016 # GraphQL variables
  forced="$(gh api graphql --paginate -F owner="${REPO%/*}" -F repo="${REPO#*/}" -F pr="$PR" -f query='
    query($owner: String!, $repo: String!, $pr: Int!, $endCursor: String) {
      repository(owner: $owner, name: $repo) { pullRequest(number: $pr) {
        timelineItems(first: 100, itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT], after: $endCursor) {
          pageInfo { hasNextPage endCursor }
          nodes { ... on HeadRefForcePushedEvent { beforeCommit { oid } } }
        } } } }' | jq -rs '.[] | .data.repository.pullRequest.timelineItems.nodes[] | .beforeCommit.oid // empty')" || return 1
  for sha in $(printf '%s\n' "$2" "$commented" "$listed" "$forced" | awk 'NF && !seen[$0]++'); do
    records_on "$1" "$sha" || return 1
  done
}

records_on() { # app-login sha
  gh api --paginate "repos/$REPO/commits/$2/statuses?per_page=100" | jq -rs --arg me "$1" --arg sha "$2" '
    add // [] | .[] | select(.context == "pr-review" and .creator.login == $me)
    | .description | strings | select(contains("\n") | not)
    | capture("^VERDICT: (?:(?<v>OK|CONCERN|BLOCK) sha256:(?<h>[0-9a-f]{64})|(?<n>BLOCK) sha256:none)$")
    | "\($sha) \(.v // .n) \(.h // "none")"'
}

# counted <head> <hash>: reads records and prints the verdicts that count for the head, whose change has that hash:
# those of the same change, and every BLOCK on the head itself or of a change too large to hash. With no hash (the diff
# cannot be fetched) no pass counts, and every BLOCK does.
counted() {
  local sha verdict hash
  while read -r sha verdict hash; do
    [ -n "$sha" ] || continue
    if [ -n "$2" ] && [ "$hash" = "$2" ]; then
      :
    elif [ "$verdict" != BLOCK ] || { [ -n "$2" ] && [ "$sha" != "$1" ] && [ "$hash" != none ]; }; then
      continue
    fi
    printf '%s ' "$verdict"
  done
}
