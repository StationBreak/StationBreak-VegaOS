#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Records and posts the review that pr-review.yml produced.
#
#   REPO=owner/name PR=123 OUT=dir REVIEWER=app-login APP_TOKEN=... pr-review-post.sh
#
# OUT holds meta.json and review.md. Without them there is nothing to post. The record that counts is a `pr-review`
# status on the reviewed commit (review-common.sh), whose link opens this run; the run's summary and log hold the
# review. Comments are for people to read, and few, as each new one emails the owner: a BLOCK is always a new one; a
# CONCERN edits the newest one that is not a BLOCK, or starts one; an OK only edits it. GH_TOKEN only reads: everything
# written uses APP_TOKEN. The reviewer's text is untrusted: it goes inside a code fence, and the verdict is taken from
# its last line only. Running twice for one head is harmless: a BLOCK stays a BLOCK.
set -euo pipefail

: "${REPO:?}" "${PR:?}" "${OUT:?}" "${REVIEWER:?}" "${APP_TOKEN:?}"
[[ "$PR" =~ ^[0-9]+$ ]] || { echo "PR must be a number" >&2; exit 2; }
[ -s "$OUT/meta.json" ] && [ -s "$OUT/review.md" ] || { echo "nothing to post"; exit 0; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

head="$(jq -r .head "$OUT/meta.json")"
[[ "$head" =~ ^[0-9a-f]{40}$ ]] || { echo "no head sha" >&2; exit 2; }
change="$(jq -r .change "$OUT/meta.json")"
[[ "$change" =~ ^([0-9a-f]{64}|none)$ ]] || { echo "no change hash" >&2; exit 2; }
# The verdict is the last line with text on it, exactly; anything else counts as BLOCK.
tr -d '\r' <"$OUT/review.md" >"$tmp/review"
last="$(awk 'NF { line = $0 } END { print line }' "$tmp/review")"
note=""
if [[ "$last" =~ ^VERDICT:\ (BLOCK|CONCERN|OK)$ ]]; then
  verdict="${BASH_REMATCH[1]}"
else
  verdict=BLOCK
  note="Malformed reviewer verdict: counted as BLOCK."
fi

# A newer head gets its own run, but a BLOCK is kept: a later review does not clear it, and may not repeat it.
now="$(gh api "repos/$REPO/pulls/$PR" | jq -r .head.sha)"
moved=""
[ "$now" = "$head" ] || moved=true
if [ -n "$moved" ] && [ "$verdict" != BLOCK ]; then
  echo "the head moved: nothing posted"
  exit 0
fi

# A comment holds 65536 characters. What is added around the review is bounded too: file names are cut below, and so
# are absurd backtick runs, which the fence has to outdo.
# shellcheck disable=SC2016 # the backticks are literal
sed 's/`\{100,\}/```/g' "$tmp/review" >"$tmp/short" && mv "$tmp/short" "$tmp/review"
if [ "$(wc -c <"$tmp/review")" -gt 60000 ]; then
  head -c 60000 "$tmp/review" | iconv -c -f UTF-8 -t UTF-8 >"$tmp/cut" || true
  printf '\n(cut: too long for a comment)\n' >>"$tmp/cut"
  mv "$tmp/cut" "$tmp/review"
fi
# Longer than any backtick run inside, so the text cannot close it.
longest="$({ grep -o '`\+' "$tmp/review" || true; } | awk '{ if (length > n) n = length } END { print n + 0 }')"
fence="$(printf '%*s' "$((longest < 3 ? 4 : longest + 1))" '' | tr ' ' '`')"

{
  printf 'Reviewed sha: %s\n\n' "$head"
  # File names are the author's: in code spans, so they mention nobody.
  jq -r 'if (.held | length) > 0 then
      "Held paths changed (they need the owner'\''s approval): "
      + ([.held[:20][] | "`" + (.[0:200] | gsub("[[:cntrl:]`]"; "?")) + "`"] | join(", "))
      + (if (.held | length) > 20 then " and more" else "" end) + "\n"
    else empty end' "$OUT/meta.json"
  [ -z "$note" ] || printf '%s\n\n' "$note"
  printf '%s\n' "$fence"
  cat "$tmp/review"
  printf '\n%s\n\nVERDICT: %s\n' "$fence" "$verdict"
} >"$tmp/body"

as_app() { GH_TOKEN="$APP_TOKEN" gh api -X POST "$@" >/dev/null; }
status() { # context state description [link]
  as_app "repos/$REPO/statuses/$head" -f context="$1" -f state="$2" ${4:+-f "target_url=$4"} -f description="$3"
}
# How an OK, which may have no comment, is found again.
link=""
if [ -n "${GITHUB_SERVER_URL:-}" ] && [ -n "${GITHUB_RUN_ID:-}" ]; then
  link="$GITHUB_SERVER_URL/$REPO/actions/runs/$GITHUB_RUN_ID"
fi

# The record first. A BLOCK then fails review-verdict at once, so that no failure further down leaves an earlier pass.
state=success
[ "$verdict" != BLOCK ] || state=failure
status pr-review "$state" "VERDICT: $verdict sha256:$change" "$link"
[ "$verdict" != BLOCK ] || [ -n "$moved" ] || status review-verdict failure "A review ended BLOCK: it needs the owner"
# A failed summary must not stop what follows, which may be all that replaces an earlier pass.
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  cat "$tmp/body" >>"$GITHUB_STEP_SUMMARY" || echo "::warning::the review is not in the job summary"
fi
# Actions obeys workflow commands on stdout: off while the untrusted text is printed, until a token it cannot guess.
token="$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
printf '::stop-commands::%s\n' "$token"
cat "$tmp/body"
printf '\n::%s::\n' "$token"

# The comment to edit: the App's newest review that is not a BLOCK. A BLOCK is never edited: records() reads its sha.
old=""
if [ "$verdict" != BLOCK ]; then
  old="$(gh api --paginate "repos/$REPO/issues/$PR/comments?per_page=100" | jq -rs --arg me "$REVIEWER" '
    [add // [] | .[] | select(.user.login == $me) | . as {$id} | (.body // "")
      | select(startswith("Reviewed sha: "))
      | select([split("\n")[] | sub("\r$"; "") | select(test("\\S"))] | last != "VERDICT: BLOCK")
      | $id] | max // empty')"
  [[ "$old" =~ ^[0-9]*$ ]] || { echo "no comment id" >&2; exit 2; }
fi
if [ -n "$old" ]; then
  GH_TOKEN="$APP_TOKEN" gh api -X PATCH "repos/$REPO/issues/comments/$old" -F body=@"$tmp/body" >/dev/null
  did="edited"
elif [ "$verdict" != OK ]; then
  as_app "repos/$REPO/issues/$PR/comments" -F body=@"$tmp/body"
  did="posted"
else
  did="no comment"
fi
[ "$verdict" != BLOCK ] || as_app "repos/$REPO/issues/$PR/labels" -f 'labels[]=needs-phil'
APP_MODE=true STATUS_TOKEN="$APP_TOKEN" bash "$(dirname "$0")/review-verdict.sh"
echo "$did: $verdict"
