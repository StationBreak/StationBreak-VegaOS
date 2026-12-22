# Contributing to StationBreak for Vega OS

Thanks for helping. This page covers how to open a pull request, how to run the checks on your machine, and what you
agree to when you contribute.

StationBreak for Vega OS is a port of the [StationBreak](https://github.com/StationBreak/stationbreaktv) app, which is
the reference for how it behaves. Read [CONVENTIONS.md](CONVENTIONS.md) first: it holds the rules every change follows.

## Opening a pull request

1. Fork the repository and create a branch from `main`.
2. Make your change. Keep each pull request to one change, so it's easy to review.
3. Write or port the failing test first, then the code (see [CONVENTIONS.md](CONVENTIONS.md), "How to work").
4. Run the checks in [Before you push](#before-you-push).
5. Open a pull request against `main` and fill in the template: what changed, and the proof that it works. Keep it short.

The checks in [CI checks](#ci-checks) must pass before a pull request can merge.

## Before you push

You need Node 20 or newer. The Vega SDK is only needed to build the `.vpkg` package or run on a device or the Vega
Virtual Device; the checks below need no SDK and no device.

The core tests compare against the reference app's specification and golden vectors, so check the reference out next
to this repository first, at the commit in `REFERENCE_COMMIT`:

```bash
scripts/reference.sh
```

That clones `https://github.com/StationBreak/stationbreaktv.git` to `../stationbreaktv` (or fetches it) and checks out
the pinned commit. The same by hand:

```bash
git clone https://github.com/StationBreak/stationbreaktv.git ../stationbreaktv
git -C ../stationbreaktv checkout "$(cat REFERENCE_COMMIT)"
```

Read the reference only; never edit it ([CONVENTIONS.md](CONVENTIONS.md)). The tests read its specification
(`../stationbreaktv/docs/rules-format.md`) and golden vectors (`../stationbreaktv/docs/rules-format/vectors/`) from
disk. The vector files are large, so let the tests read them rather than pasting them anywhere. Then, from the
repository root:

```bash
npm ci
npm run lint
npm run build
npm test
```

The app is not an npm workspace. It has its own install:

```bash
cd app
npm ci
npm run lint
npm run typecheck
npm test
```

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/): a type, an optional scope, and a short summary. For
example:

```text
feat(scheduler): add the play-order tie-break
docs: fix a broken link in the README
```

The pull request title must follow it too: CI checks it (`.github/workflows/pr-title.yml`), because the squash-merge commit takes the title and the version bump on main reads its type (`feat` raises MINOR, a `!` raises MAJOR or, while MAJOR is 0, MINOR, anything else PATCH).

Common types are `feat`, `fix`, `docs`, `test`, `build`, `ci` and `chore`. Name the issue the change belongs to with
`Refs #<issue>` in the body. Say why a new dependency is needed in the commit message.

## Privacy

Test data is synthetic only. Don't put a real server address, token, user name, password, device IP address, library
name, media title, file name or item ID in code, tests, fixtures, commits, issues or logs
([CONVENTIONS.md](CONVENTIONS.md), "Privacy"). Tests use no network.

## License

StationBreak is licensed under the GNU General Public License, version 3 or later, with an additional permission for
app stores ([LICENSE](LICENSE), [NOTICE](NOTICE)). Its SPDX identifier is:

```text
GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
```

**When you contribute, you agree that your contribution is licensed under these same terms, including the app-store
permission.** You keep your copyright. The full text of the additional permission is at the end of
[LICENSE](LICENSE).

## CI checks

CI runs in GitHub Actions on pushes to `main` and on pull requests that target `main`, and not for a change that only
touches `docs/` or Markdown files. It runs one job that does what [Before you push](#before-you-push) does: it checks
out the reference, then runs the root lint, build and test, and the app's install, lint, type-check and test. CI
doesn't build the `.vpkg`, because that needs the Vega SDK. A weekly workflow reports how far the reference has moved
past the commit this port follows (`REFERENCE_COMMIT`).

## Security

To report a security vulnerability, follow [SECURITY.md](SECURITY.md). Please don't open a public issue for it.
