# Conventions (read before every change)

This repo is a port of StationBreak, a "live TV channels from your Jellyfin library" app, from its
Android/Fire TV reference implementation. The reference is the public repo `StationBreak/stationbreaktv`, checked
out read-only next to this one at `../stationbreaktv`, pinned to the commit in `REFERENCE_COMMIT`. Never edit it.

## The one rule that matters most

The same account, the same library selection and the same recorded inputs must give **the same lineup on every
device** (reference `docs/adr/0002-determinism-scope.md`). A viewer with a Fire TV and this device must see the
same show on channel 5 at 8 pm. So:

- `../stationbreaktv/docs/rules-format.md` is the spec for rules files, the pool, ordering, epochs and building the
  schedule. When the spec and the Kotlin disagree, stop and say so in your reply; do not pick one.
- `../stationbreaktv/docs/rules-format/vectors/*.json` are golden vectors. Every value in them must be reproduced
  exactly. A vector test is never skipped, loosened, rounded, or "fixed" by editing the vector file.
- Never use the platform's random-number generator, default hash, locale-aware string functions, or floating
  point where the spec uses whole numbers. Time is milliseconds since the Unix epoch as a 64-bit whole number.
- Logic with no doc vector (the starter catalog, the planner, curation, the kid and grown-up holds, leftovers)
  is ported from the Kotlin in `../stationbreaktv/core/engine/src/commonMain` and proven by porting the matching
  tests from `core/engine/src/commonTest` with the same inputs and expected values.

## How to work

- Test first. Write or port the failing test, run it, then write the code. Run the full test command before you
  say you are done.
- Small steps: one function or one vector file at a time. Do not write code for a later milestone.
- Port behaviour, not structure. Match the reference's names for domain concepts (pool, epoch, seed_n, run, block,
  recipe, hold, leftovers) so the two codebases can be compared, but write idiomatic code for this platform.
- No dependency without a reason written in the commit message. No network access in tests.
- Commit messages: Conventional Commits (`feat(scheduler): ...`), with the reference file or doc section ported
  named in the body, and `Refs #<issue>`.

## Privacy (hard rules)

- No server addresses, tokens, user names, passwords, device IPs, library names, media titles, file names or
  item IDs from a real server in code, tests, fixtures, commits, issues or logs. Test data is synthetic only
  (the reference's `SyntheticLibrary` and the doc vectors are fine).
- Never log a playback URL: Jellyfin playlists can carry `api_key=` (reference ADR-0016).
- The Vega media package (`@amazon-devices/react-native-w3cmedia`) logs through `console` too: at its release level
  (INFO) a text track's URI and, at WARN, every rendered cue's text. The app sets its level to NONE (release) or ERROR
  (debug) after every player (`live/player/platformLogging.ts`, #149) and adds a subtitle only when that holds. The
  package is pinned, and `w3cmediaLogging.audit.test.ts` fails on an upgrade until its logging has been read again; it
  covers the package's `dist/*.js` ERROR lines, not its Hermes `SystemBundles/` nor the OS-provided copy a stick runs, so
  the device log must be checked for `api_key=`, URLs and cue text too.
- Tokens live only in the platform's secure storage.

## Jellyfin

Jellyfin 12 only (reference ADR-0006). The app signs in as a normal, non-admin user with username/password or
Quick Connect (ADR-0001). It reads what that user can see; it never asks for admin rights.

## Vega OS specifics

- Language: TypeScript (strict), React Native for Vega (Vega SDK 2.x, React Native 0.83, Hermes).
- Layout: `packages/core/` is plain TypeScript with no React, React Native or Vega imports (primitives, rules, pool,
  scheduler, engine). It runs under Node in CI. `packages/jellyfin/` is the server client (fetch only).
  `app/` is the React Native for Vega app.
- Tests: Jest (or the runner the scaffold issue chose) for `packages/*`, run in CI under Node with no device.
- 64-bit arithmetic: `bigint` with `BigInt.asUintN(64, ...)` after every add, multiply and shift, unless the
  spike issue found `bigint` unusable or too slow on the device's Hermes; then two 32-bit halves. Never use
  `number` for a 64-bit value. Use `>>` on `bigint` only after `asUintN(64, ...)`, so the shift is logical.
- JSON: the rules format forbids duplicate keys, a BOM, `1.0`/`1e2` for whole numbers and 64-bit numbers as JSON
  numbers (`JSON.parse` silently accepts or rounds these). Seeds and 64-bit values are decimal strings; parse them
  with the strict reader, not `JSON.parse` alone.
- Lower-end Fire TV sticks are the floor: measure on a real device, not the Vega Virtual Device.
