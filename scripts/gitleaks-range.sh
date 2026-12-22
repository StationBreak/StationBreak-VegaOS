#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#
# Scans the commits in <base>..<tip> for secrets with gitleaks 8.30.1, using the .gitleaks.toml from <base>.
# Usage: gitleaks-range.sh <base> <tip>     (exit 0 clean, 1 findings or no tool available)
set -euo pipefail

[ $# -eq 2 ] || { echo "usage: gitleaks-range.sh <base> <tip>" >&2; exit 2; }
base="$1" tip="$2"
version="8.30.1"
# The multi-arch index digest of the tag above (ghcr.io/gitleaks/gitleaks); bump both together.
image_digest="sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f"
empty_tree="4b825dc642cb6eb9a060e54bf8d69288fbee4904"
cd "$(git rev-parse --show-toplevel)"

# The base's config, so a branch can't loosen the scan of its own commits.
cfg="$(mktemp -d)"
trap 'rm -rf "$cfg"' EXIT
if ! git show "$base:.gitleaks.toml" >"$cfg/gitleaks.toml" 2>/dev/null; then
  printf '[extend]\nuseDefault = true\n' >"$cfg/gitleaks.toml"
fi
# Fail closed: a <tip> that does not resolve must never read as a clean scan.
if ! tipsha="$(git rev-parse --verify -q "$tip^{commit}")"; then
  echo "gitleaks-range: cannot resolve $tip to a commit; refusing to report a clean scan" >&2
  exit 1
fi
# Shas, not names: the scan runs against the common git dir, where HEAD is not this worktree's HEAD.
# <emptytree>..<tip> is not a valid log range: scan the whole history of <tip>.
if [ "$base" = "$empty_tree" ]; then range="$tipsha"; else
  if ! basesha="$(git rev-parse --verify -q "$base^{commit}")"; then
    echo "gitleaks-range: cannot resolve base $base to a commit (fetch it); refusing to report a clean scan" >&2
    exit 1
  fi
  range="$basesha..$tipsha"
fi
want="$(git rev-list --count "$range")"
if [ "$want" -eq 0 ]; then
  echo "gitleaks-range: nothing new to scan"
  exit 0
fi
# --diff-merges: plain git log shows no diff for a merge, so a secret added only in a merge resolution would pass.
# --text: a .gitattributes `-diff` or `binary` entry, or a NUL byte, would otherwise hide a file's content.
opts="$range --diff-merges=first-parent --text"
# The scan source is the common git dir, not the working tree: gitleaks also reads <source>/.gitleaksignore,
# and a branch must not be able to suppress findings in its own commits. A linked worktree shares this dir.
common="$(git rev-parse --path-format=absolute --git-common-dir)"

# A gitleaks on PATH is used only at the pinned version: another one has other rules.
have="$(gitleaks version 2>/dev/null || true)"
if [ "${have#v}" = "$version" ]; then
  gitleaks git "$common" --config "$cfg/gitleaks.toml" --log-opts="$opts" \
    --ignore-gitleaks-allow --gitleaks-ignore-path "$cfg" \
    --redact --no-banner --exit-code 1
elif command -v docker >/dev/null 2>&1; then
  # Same absolute path in the container; the container's user doesn't own it, so tell git that one dir is safe.
  # A clone that borrows objects (objects/info/alternates) needs those dirs mounted too; one that cannot be read fails closed below.
  mounts=() altenv="" n=0
  alt="$common/objects/info/alternates"
  if [ -f "$alt" ]; then
    while IFS= read -r a || [ -n "$a" ]; do
      [ -n "$a" ] || continue
      case "$a" in /*) ;; *) a="$common/objects/$a" ;; esac
      case "$a" in *,* | *\"*) echo "gitleaks-range: alternates entry contains a comma or quote, which a mount spec cannot carry; refusing a clean scan" >&2; exit 1 ;; esac
      entry="$a"
      a="$(cd "$a" 2>/dev/null && pwd -P)" || { echo "gitleaks-range: alternates entry $entry is not readable; refusing a clean scan" >&2; exit 1; }
      # Mounted under /alt/<n>, never over an image path; the container finds them through the env var (no ":" in a mount spec).
      case "$a" in *,* | *\"*) echo "gitleaks-range: resolved alternates path contains a comma or quote; refusing a clean scan" >&2; exit 1 ;; esac
      mounts+=(--mount "type=bind,src=$a,dst=/alt/$n,readonly")
      altenv="${altenv:+$altenv:}/alt/$n"
      n=$((n + 1))
    done <"$alt"
  fi
  docker run --rm --network none --entrypoint sh -v "$common:$common:ro" ${mounts[@]+"${mounts[@]}"} -v "$cfg":/cfg:ro -w "$common" \
    -e OPTS="$opts" -e RANGE="$range" -e WANT="$want" -e GITDIR="$common" ${altenv:+-e GIT_ALTERNATE_OBJECT_DIRECTORIES="$altenv"} \
    "ghcr.io/gitleaks/gitleaks:v$version@$image_digest" -c '
      git config --global --add safe.directory "$GITDIR"
      got="$(git --git-dir="$GITDIR" rev-list --count "$RANGE" 2>/dev/null)" && [ "$got" = "$WANT" ] || {
        echo "gitleaks-range: git in the container cannot read the repository ($RANGE); refusing a clean scan" >&2
        exit 1
      }
      gitleaks git "$GITDIR" --config /cfg/gitleaks.toml --log-opts="$OPTS" \
        --ignore-gitleaks-allow --gitleaks-ignore-path /cfg \
        --redact --no-banner --exit-code 1'
else
  echo "gitleaks-range: need gitleaks $version on PATH or docker (image ghcr.io/gitleaks/gitleaks:v$version@$image_digest). Install one." >&2
  exit 1
fi
