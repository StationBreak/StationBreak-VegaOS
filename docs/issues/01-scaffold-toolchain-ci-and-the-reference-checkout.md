# #1 Scaffold, toolchain, CI and the reference checkout

Mirror of GitHub issue #1 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

**Goal:** an empty app that builds, a test command that runs, CI on every push.

- Add `CONVENTIONS.md` (the porting rules) and a `REFERENCE_COMMIT` file containing `bcf13faa`.
- `scripts/reference.sh` clones `StationBreak/stationbreaktv` to `../stationbreaktv` and checks out
  `REFERENCE_COMMIT`. CI runs it before tests (read-only use).
- npm workspaces: `packages/core`, `packages/jellyfin`, `app` (React Native for Vega app from the Vega SDK
  2.x template).
- TypeScript strict, ESLint, Prettier, Jest for `packages/*`.
- `packages/core` must not import React, React Native or any Vega module; add a lint rule that enforces it.
- CI (GitHub Actions, private repo): build + lint + core tests on every push and PR.
- A test that loads one file from `../stationbreaktv/docs/rules-format/vectors/` proves the path works.

**Done when:** CI is green on a PR that contains one trivial passing test and the vector-path test.

No LICENSE file yet: the licence of the port is the owner's decision.
