#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Decides whether a pull request gets an automatic review (pr-review.yml) and gathers what the reviewer reads.
#
#   REPO=owner/name PR=123 REVIEWER=app-login FORCE=true|false INPUT=dir OUT=dir pr-review-collect.sh
#
# Run from a checkout of main (CODEOWNERS is read from it). Writes the diff, the pull request and issue texts and the
# held paths to INPUT, and OUT/meta.json for pr-review-post.sh. In GITHUB_OUTPUT, `review` says whether Claude runs and
# `post` whether there is something to post. A diff too large to review gets OUT/review.md with a BLOCK here instead.
# Everything read from the pull request is untrusted data: it is only written to files.
set -euo pipefail

: "${REPO:?}" "${PR:?}" "${REVIEWER:?}" "${INPUT:?}" "${OUT:?}" "${GITHUB_OUTPUT:?}"
[[ "$PR" =~ ^[0-9]+$ ]] || { echo "PR must be a number" >&2; exit 2; }
# shellcheck source=review-common.sh
. "$(dirname "$0")/review-common.sh"
max_bytes="${MAX_DIFF_BYTES:-400000}"
mkdir -p "$INPUT" "$OUT"

decide() { # review post
  printf 'review=%s\npost=%s\n' "$1" "$2" >>"$GITHUB_OUTPUT"
}
skip() {
  echo "skip #$PR: $1"
  decide false false
  exit 0
}

pull="$(gh api "repos/$REPO/pulls/$PR")"
head="$(jq -r .head.sha <<<"$pull")"
base="$(jq -r .base.sha <<<"$pull")"
author="$(jq -r .user.login <<<"$pull")"

[ "$(jq -r .state <<<"$pull")" = open ] || skip "not open"
[ "$(jq -r .draft <<<"$pull")" = false ] || skip "a draft"
# A bot's is reviewed only when asked by hand, which takes write access, so the outsider rule below is not for it.
bot=false
if [ "$(jq -r .user.type <<<"$pull")" = Bot ] || [[ "$author" == *"[bot]" ]]; then
  [ "${FORCE:-false}" = true ] || skip "a bot's"
  bot=true
fi

# An outsider costs review quota only after a merged pull request here, or the owner's label.
case "$bot $(jq -r .author_association <<<"$pull")" in
  true\ * | *\ OWNER | *\ MEMBER | *\ COLLABORATOR) ;;
  *)
    if ! jq -e 'any(.labels[]?; .name == "ok-to-review")' <<<"$pull" >/dev/null; then
      merged="$(gh api -X GET search/issues -f q="repo:$REPO is:pr is:merged author:$author" | jq -r .total_count)"
      [ "$merged" -gt 0 ] || skip "a first-time contributor's, without ok-to-review"
    fi
    ;;
esac

# Pinned to both shas, so a push in between cannot change what is reviewed.
too_large=""
hash=""
if gh api -H 'Accept: application/vnd.github.diff' "repos/$REPO/compare/$base...$head" >"$INPUT/diff.patch" 2>"$INPUT/error"; then
  size="$(wc -c <"$INPUT/diff.patch")"
  [ "$size" -gt 0 ] || { echo "GitHub served an empty diff" >&2; exit 1; }
  hash="$(normalise <"$INPUT/diff.patch" | hash_change)"
  [ "$size" -le "$max_bytes" ] || too_large="its diff is $size bytes, over the limit of $max_bytes"
elif grep -qE 'HTTP (406|422)' "$INPUT/error"; then
  too_large="GitHub will not serve its diff"
else
  # Anything else may pass next time: fail, and the status stays pending.
  cat "$INPUT/error" >&2
  exit 1
fi
rm "$INPUT/error"
# Never review a change twice, unless asked to by hand. A commit's review counts only for the change it was of.
if [ "${FORCE:-false}" != true ]; then
  reviews="$(records "$REVIEWER" "$head")"
  [ -z "$(counted "$head" "$hash" <<<"$reviews")" ] || skip "this change has a review"
fi

# The paths that wait for the owner: CLAUDE.md's list and CODEOWNERS (both from main). An entry ending in / is a
# directory, and so is one CODEOWNERS ends in /**. CLAUDE.md is the source of the list below: change it there first.
owned="$(awk '/^[[:space:]]*\// { sub(/^\//, "", $1); sub(/\/\*\*$/, "/", $1); print $1 }' .github/CODEOWNERS)"
# From the same two shas as the diff. GitHub lists 300 files at most, so a held one could be missing.
held="$(gh api "repos/$REPO/compare/$base...$head" | jq -c --arg owned "$owned" '
  (.files // error("no file list")) as $files
  | ([".github/", "renovate.json", ".gitleaks.toml", ".claude/", ".githooks/",
      "scripts/pre-push-check", "scripts/gitleaks-range.sh", "CLAUDE.md"]
     + ($owned | split("\n") | map(select(. != "")))) as $held
  | [$files[] | .filename, (.previous_filename // empty)
     | . as $f | select(any($held[]; . as $h | $f == $h or ($f | startswith($h | rtrimstr("/") + "/"))))]
  | unique
  | if ($files | length) >= 300 then ["(300 or more files changed)"] + . else . end')"
jq -r '.[] | gsub("[[:cntrl:]]"; "?")' <<<"$held" >"$INPUT/held-paths.txt"
# The hash of what is reviewed goes into the record.
recorded="$hash"
[ -z "$too_large" ] || recorded=none
jq -n --arg head "$head" --arg change "$recorded" --argjson held "$held" '{head: $head, change: $change, held: $held}' >"$OUT/meta.json"

if [ -n "$too_large" ]; then
  printf 'Too large to review automatically: %s. It needs a review by hand.\n\nVERDICT: BLOCK\n' "$too_large" >"$OUT/review.md"
  echo "#$PR: too large to review"
  decide false true
  exit 0
fi

jq -r '.title, "", (.body // "")' <<<"$pull" >"$INPUT/pr.txt"
# Up to three issues of this repository that the body says it closes. Digits only reach the API path.
issues="$(jq -r '[(.body // "") | scan("(?i)\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|addresses):?[ \t]+#([0-9]{1,9})\\b")[0]]
  | reduce .[] as $n ([]; if index([$n]) then . else . + [$n] end) | .[0:3][]' <<<"$pull")"
for n in $issues; do
  if gh api "repos/$REPO/issues/$n" >"$INPUT/issue.json" 2>"$INPUT/error"; then
    jq -r '.title, "", (.body // "")' "$INPUT/issue.json" >"$INPUT/issue-$n.txt"
  elif ! grep -qE 'HTTP (404|410)' "$INPUT/error"; then
    # A review without an issue the pull request names would check less than it claims: fail.
    cat "$INPUT/error" >&2
    exit 1
  fi
  rm "$INPUT/issue.json" "$INPUT/error"
done
echo "#$PR: review ${head:0:7}"
decide true true
