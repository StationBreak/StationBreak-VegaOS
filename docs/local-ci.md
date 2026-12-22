# Local CI

This repository is private, so GitHub Actions minutes are limited. To keep within them:

- GitHub CI (`.github/workflows/ci.yml`) runs only on pushes to `main` and on PRs whose base is `main`.
  A newer push to the same PR cancels the older run.
- Stacked PRs (base is another branch) get no GitHub CI. Before review or merge, run the same checks
  locally and post the result on the PR:

  ```sh
  scripts/local-ci.sh <pr-number> --post
  ```

  The script checks out the PR's head commit in a temporary worktree, runs both CI jobs' steps (the
  secret scan and hook tests; root lint, build and test; app lint, type-check and test), prints the result, and with `--post` adds a
  comment with the commit, each step's result and the test totals. It posts no logs.

- A stack still gets GitHub CI when its last PR targets `main`. Merging into `main` still waits for
  that run and any automated reviewers.

The script runs inside a memory-capped systemd user scope pinned to a few CPUs (`SB_CI_MEMORY`, default 12G;
`SB_CI_CPUS`, default 6; the CPU pin also limits Jest's workers) when `systemd-run` is
available, so a runaway run is killed rather than exhausting the machine. Run one local CI at a time.

## Reference drift

`scripts/reference-drift.sh` prints how far the reference has moved past `REFERENCE_COMMIT`, grouped by what the port
must follow (rules format and engine first). The weekly `reference-drift` workflow runs it with `--issue`, which keeps
one "Reference drift" issue up to date (and closes it when the pin catches up).
