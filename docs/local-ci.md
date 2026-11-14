# Local CI

This repository is private, so GitHub Actions minutes are limited. To keep within them:

- GitHub CI (`.github/workflows/ci.yml`) runs only on pushes to `main` and on PRs whose base is `main`.
  A newer push to the same PR cancels the older run.
- Stacked PRs (base is another branch) get no GitHub CI. Before review or merge, run the same checks
  locally and post the result on the PR:

  ```sh
  scripts/local-ci.sh <pr-number> --post
  ```

  The script checks out the PR's head commit in a temporary worktree, runs both CI jobs' steps (root
  lint, build and test; app lint, type-check and test), prints the result, and with `--post` adds a
  comment with the commit, each step's result and the test totals. It posts no logs.

- A stack still gets GitHub CI when its last PR targets `main`. Merging into `main` still waits for
  that run and any automated reviewers.
