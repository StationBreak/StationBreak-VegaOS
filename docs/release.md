# Releasing a Vega build

`scripts/release.sh` builds, validates, tags and publishes a test build. It runs in GitHub Actions (the `release`
workflow installs the Vega SDK on a GitHub runner) or on any machine with the SDK, such as popos.

## Steps

1. Merge what goes in the build into `main` and wait for green CI.
2. Update `docs/beta-known-issues.md` if testers should know something new.
3. Actions tab, `release` workflow, Run workflow. Leave "dry run" ticked to build and validate only (the packages are
   kept as the `vega-dry-run` artifact); untick it to publish. Or on popos, in any clone of this repo:

   ```sh
   export PATH="$HOME/.local/node/bin:$PATH"   # node 22; the system node 18 is too old
   scripts/release.sh --dry-run                # optional: build and validate, publish nothing
   scripts/release.sh
   ```

4. Download `app_armv7.vpkg` (the Fire TV Stick) from the GitHub prerelease and upload it to Amazon Live App Testing
   for `tv.stationbreak.app`. The upload stays manual.

## What the script does

- Builds `origin/main` in a temporary worktree, so the clone you run it from is untouched.
- Build number: one more than the highest `vX.Y.Z-bN` tag, or than `build-number` in `app/manifest.toml` when there is
  none. Amazon needs a higher build number for every upload. The SDK's `build-vega` on popos (2.0.13986) has no
  `--build-number` flag, so the script writes it into the manifest on a release commit that only the tag points at.
  `main` is never pushed to.
- Runs `npm ci` and `npm run build:release` in `app/` (this also clears the debug sign-in preset), then
  `vega exec vpt validate` and checks `vpt info` reports the new build number for every `.vpkg`.
- Pushes the annotated tag `vX.Y.Z-bN` and makes a GitHub prerelease with the `.vpkg` files and `SHA256SUMS`.

Sources the SDK env from `~/vega/env` when `vega` is not on `PATH` (`SB_VEGA_ENV` overrides it).

## Version bumps

The version lives in `app/manifest.toml`, `app/package.json`, its lockfile and `APP_VERSION`; `app/src/versions.test.ts`
keeps them equal. Bump them together in a normal PR. For an Appstore submission Amazon wants both the version and the
build number higher than the last one ([app version](https://developer.amazon.com/docs/vega/2.0/app-version)).

## If it stops halfway

- Before the tag push: nothing was published. Fix the cause and run it again; it replaces the old output folder. If
  the push itself failed, the local tag is left behind and the next run takes the next number (a gap is harmless), or
  delete it with `git tag -d <tag>` to reuse the number.
- Tag pushed but no release: delete the tag (`git push origin :refs/tags/<tag>` and `git tag -d <tag>`) and run it
  again. Nothing went to Amazon under that number, so it can be reused.

Build 1 (0.1.0, `d5435c0`) was made by hand before this script and has no tag, so the first scripted build is 2.
