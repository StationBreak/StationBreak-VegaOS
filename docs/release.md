# Releasing a Vega build

Every merge to `main` is a release. `.github/workflows/semantic-release.yml` tags `vX.Y.Z` and publishes a GitHub
release with notes (breaking is MAJOR, or MINOR while MAJOR is 0; `feat` is MINOR; anything else PATCH). The tag starts
the `Release` workflow, which builds on a GitHub runner with Amazon's Vega SDK installer (SDK 2.0.13986), validates every
`.vpkg` with `vpt`, and adds the packages, `SHA256SUMS` and build-provenance attestations to that release. The source
keeps a placeholder version: the build takes it from the tag (`scripts/set-version.sh`).

It needs a GitHub App that can create `v*` tags: variable `VERSION_BOT_APP_ID` and secret `VERSION_BOT_PRIVATE_KEY` of
the environment `semantic-release`, limited to `main`. Until then no release is made. Tag `v0.1.0` by hand first, or the
first release is 1.0.0.

## Shipping a build

1. Update `docs/beta-known-issues.md` if testers should know something new.
2. Upload `stationbreak-vega-armv7-v<version>.vpkg` (the Fire TV Stick) from the release to Amazon Live App Testing for
   `tv.stationbreak.app`. The other architectures are attached for completeness.

A pre-release is still a tag you push by hand (`vX.Y.Z-beta.N`); its release is a draft that you publish.

## Tags and build numbers

Tags are `vX.Y.Z`, `vX.Y.Z-alpha.N`, `vX.Y.Z-beta.N` or `vX.Y.Z-rc.N` (MINOR and PATCH 0 to 999, N 0 to 29), the same as
the Fire app. Amazon needs a higher build number for every upload, so the build number comes from the tag with the Fire
app's versionCode formula: `((MAJOR*1000 + MINOR)*1000 + PATCH)*100 + stage`, where the stage is N for alpha, 30+N for
beta, 60+N for rc and 99 for a final. `v0.1.0-beta.1` is 100031 (the earlier tags used an older scale, so every new number is higher). MAJOR 20 is the most that fits 2,100,000,000, the limit Fire has for its versionCode. The workflow refuses a tag whose number is not above
every published release with packages, a tag not on `main`, and a tag whose release already has packages. The build number is written into the manifest in the CI checkout only (`build-vega`
2.0.13986 has no `--build-number` flag); the manifest version stays `MAJOR.MINOR.PATCH`.

Build 1 (0.1.0, `d5435c0`) was built by hand before this workflow and has no tag or release.

## If a run fails

Fix a passing fault by re-running the failed jobs. For a fault in the code, merge the fix: that merge makes the next
release.
