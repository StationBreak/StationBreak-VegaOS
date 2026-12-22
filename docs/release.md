# Releasing a Vega build

Releases work like the Fire TV app's (stationbreaktv `release.yml`): push a version tag, CI builds a draft GitHub
release, you publish it and upload to Amazon by hand.

## Steps

1. Merge what goes in the build into `main` and wait for green CI. Update `docs/beta-known-issues.md` if testers should
   know something new.
2. The tag's `MAJOR.MINOR.PATCH` must be the app version on `main` (`version.txt`, `app/manifest.toml`, `app/package.json`,
   its lockfile and `APP_VERSION`, kept equal by `app/src/versions.test.ts`). A bot raises all of them after every merge
   to `main` (`.github/workflows/version-bump.yml`, `scripts/version-bump.sh`: breaking is MAJOR, or MINOR while MAJOR is 0;
   `feat` is MINOR; anything else PATCH), so tag the commit that carries the version you want.
3. Tag `main` and push the tag:

   ```sh
   git tag -a v0.1.0-beta.1 -m "Vega 0.1.0 beta 1" origin/main
   git push origin v0.1.0-beta.1
   ```

4. The `Release` workflow builds on a GitHub runner with Amazon's Vega SDK installer (SDK 2.0.13986), validates every
   `.vpkg` with `vpt`, and makes a draft release (a pre-release for `-alpha`, `-beta` and `-rc` tags) with the packages,
   `SHA256SUMS`, build-provenance attestations and notes from the commits since the previous tag.
5. Edit the notes, publish the draft, then upload `stationbreak-vega-armv7-v<version>.vpkg` (the Fire TV Stick) to
   Amazon Live App Testing for `tv.stationbreak.app`. The other architectures are attached for completeness.

## Tags and build numbers

Tags are `vX.Y.Z`, `vX.Y.Z-alpha.N`, `vX.Y.Z-beta.N` or `vX.Y.Z-rc.N` (MINOR and PATCH 0 to 999, N 0 to 29), the same as
the Fire app. Amazon needs a higher build number for every upload, so the build number comes from the tag with the Fire
app's versionCode formula: `((MAJOR*1000 + MINOR)*1000 + PATCH)*100 + stage`, where the stage is N for alpha, 30+N for
beta, 60+N for rc and 99 for a final. `v0.1.0-beta.1` is 100031 (the earlier tags used an older scale, so every new number is higher). MAJOR 20 is the most that fits 2,100,000,000, the limit Fire has for its versionCode. The workflow refuses a tag whose number is not above
every published release, a tag not on `main`, a tag whose `MAJOR.MINOR.PATCH` is not `app/package.json`'s version, and
a second release for the same tag. The build number is written into the manifest in the CI checkout only (`build-vega`
2.0.13986 has no `--build-number` flag); the manifest version stays `MAJOR.MINOR.PATCH`.

Build 1 (0.1.0, `d5435c0`) was built by hand before this workflow and has no tag or release.

## If a run fails

Nothing is published before the draft release (a failure in that last step can leave a build attestation behind,
which is harmless). Fix the cause on `main`, delete the tag
(`git push origin :refs/tags/<tag>` and `git tag -d <tag>`), and tag again. A tag that never reached Amazon can be
reused.
