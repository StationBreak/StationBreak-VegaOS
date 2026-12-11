#!/usr/bin/env bash
# Builds a Vega release from origin/main and publishes it as a tagged GitHub prerelease (docs/release.md).
# The release workflow (.github/workflows/release.yml) runs it on a GitHub runner.
#
#   scripts/release.sh [--dry-run]
#
# Runs where the Vega SDK is installed (a GitHub runner or popos). The build number is one more than the highest one already released
# (tags vX.Y.Z-bN) or than app/manifest.toml's floor. It goes into a release commit that only the tag points at, so
# main is never pushed to and `git checkout <tag>` rebuilds the same package. --dry-run builds and validates but
# pushes no tag and makes no release. The .vpkg files and SHA256SUMS are kept in $SB_RELEASE_DIR/<tag>/
# (default ~/stationbreak-vega-releases).
set -euo pipefail

dry_run=""
case "${1:-}" in
  "") ;;
  --dry-run) dry_run=1 ;;
  *) echo "usage: scripts/release.sh [--dry-run]" >&2; exit 2 ;;
esac

die() { echo "release: $*" >&2; exit 1; }

# The SDK's `vega` CLI; its env file puts it on PATH.
if ! command -v vega >/dev/null 2>&1 && [ -f "${SB_VEGA_ENV:-$HOME/vega/env}" ]; then
  # shellcheck disable=SC1090
  . "${SB_VEGA_ENV:-$HOME/vega/env}"
fi
command -v vega >/dev/null 2>&1 || die "vega CLI not found: source the Vega SDK env (SB_VEGA_ENV, default ~/vega/env)"
node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
[ "$node_major" -ge 20 ] || die "node $node_major is too old (app/package.json engines: >=20); put ~/.local/node/bin first on PATH"
if [ -z "$dry_run" ]; then
  command -v gh >/dev/null 2>&1 || die "gh not found (needed to make the GitHub release)"
fi

repo_root="$(git rev-parse --show-toplevel)"
git -C "$repo_root" fetch -q --tags origin main
sha="$(git -C "$repo_root" rev-parse origin/main)"

manifest_field() { sed -n "s/^$1 = \"\{0,1\}\([^\"]*\)\"\{0,1\}\$/\1/p" "$2" | head -n 1; }
version="$(git -C "$repo_root" show "$sha:app/manifest.toml" | manifest_field version /dev/stdin)"
[ -n "$version" ] || die "app/manifest.toml has no version"
floor="$(git -C "$repo_root" show "$sha:app/manifest.toml" | manifest_field build-number /dev/stdin)"
[[ "$floor" =~ ^[0-9]+$ ]] || die "app/manifest.toml has no whole-number build-number"

last="$floor"
while read -r tag; do
  n="${tag##*-b}"
  [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -gt "$last" ] && last="$n"
done < <(git -C "$repo_root" tag -l 'v*-b*')
build=$((last + 1))
tag="v$version-b$build"
git -C "$repo_root" rev-parse -q --verify "refs/tags/$tag" >/dev/null && die "tag $tag already exists"

out="${SB_RELEASE_DIR:-$HOME/stationbreak-vega-releases}/$tag"
base="$(mktemp -d)"
work="$base/repo"
trap 'cd "$repo_root"; git -C "$repo_root" worktree remove --force "$work" >/dev/null 2>&1 || true; rm -rf "$base"' EXIT
git -C "$repo_root" worktree add -q --detach "$work" "$sha"
cd "$work"

echo "release: $tag from main ${sha:0:7}"
sed -i "s/^build-number = .*/build-number = $build/" app/manifest.toml
git commit -q -s -m "chore(release): $tag" -m "Build number $build for the Vega package, from main ${sha:0:7}." app/manifest.toml

(cd app && npm ci --no-audit --no-fund && npm run build:release)

shopt -s nullglob
pkgs=("$work"/app/build/*-release/*.vpkg)
[ "${#pkgs[@]}" -gt 0 ] || die "the build made no app/build/*-release/*.vpkg"
for p in "${pkgs[@]}"; do
  vega exec vpt validate "$p"
  info="$(vega exec vpt info "$p" --json)"
  got="$(printf '%s' "$info" | sed -n 's/.*"build_number"[[:space:]]*:[[:space:]]*"\{0,1\}\([0-9]*\).*/\1/p' | head -n 1)"
  [ "$got" = "$build" ] || die "$p reports build_number $got, expected $build"
done

# No tag exists yet, so a directory here is from a dry run or a run that stopped early.
rm -rf "$out"
mkdir -p "$out"
cp "${pkgs[@]}" "$out/"
(cd "$out" && sha256sum -- *.vpkg > SHA256SUMS)

if [ -n "$dry_run" ]; then
  echo "release: dry run, no tag pushed. Packages in $out"
  exit 0
fi

git tag -a "$tag" -m "StationBreak for Vega $version build $build"
git push -q origin "refs/tags/$tag"
gh release create "$tag" --prerelease --verify-tag --title "Vega $version build $build" \
  --notes "Vega test build $build of main ${sha:0:7}. Upload the armv7 package for the Fire TV Stick. Known issues: docs/beta-known-issues.md." \
  "$out"/*.vpkg "$out/SHA256SUMS"
echo "release: $tag published. Packages in $out"
