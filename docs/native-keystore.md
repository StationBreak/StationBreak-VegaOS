# The native keystore module (issue #60, part B)

`native/keystore/` is the C++ turbo module `StationBreakKeystore`. It seals the session blob under a non-exportable
AES-256-GCM key in the OS private keystore. The app side (the blob format, the store rules, the fallback) is in
`app/src/keystore/`. The design is `docs/design/secret-store.md` (sections 2, 4, 5, 7); the spike that proved the
module can reach the keystore is `docs/spikes/vega-keystore.md`.

**Status: unverified on device.** The Vega Virtual Device has no private keystore, so nothing here has run against a
real one. What was checked is listed under "What was and was not checked".

## Layout

- `native/keystore/` is outside the npm workspace and outside the app install. It is the SDK `idl-turbo-module`
  template, with the IDL packages the spike needed (`com.amazon.kepler.keystore`, `.crypto`, `.security`,
  `com.amazon.apmf`).
  - `kepler/turbo-modules/StationBreakKeystore.{h,cpp}` is the module; `kepler/AutoLinkInit.cpp` registers it.
  - `react-native.config.js` autolinks `libStationBreakKeystore.so`; `package.json` is the package the tarball ships.
- `app/src/keystore/keystoreContract.ts` is the contract: version, method names, error codes. The C++ repeats them,
  and `nativeContract.test.ts` greps the C++ for each one.
- `scripts/pack-keystore.sh` builds and packs. `scripts/keystoreVendor.js` holds the hashes (one copy, used by the
  script and by the tests).
- `app/vendor/stationbreak-keystore.tgz` and `.sha256` are checked in. `app/package.json` takes the tarball as
  `file:vendor/stationbreak-keystore.tgz`, so every app build autolinks it.

## Build steps

Needs the Vega SDK (`source ~/vega/env`, so `vega` is on `PATH`), node, npm, git and tar.

1. Commit your change under `native/keystore/` or to `keystoreContract.ts`. The script builds from `git archive HEAD`
   and refuses a dirty tree, so `sourceSha256` always describes committed files.
2. `scripts/pack-keystore.sh`. It builds Debug and Release for aarch64, armv7 and x86_64, drops the `.so.debug`
   symbol files, writes `BUILD.json`, packs with `npm pack --ignore-scripts`, enforces the 3 MB budget and writes
   `app/vendor/stationbreak-keystore.tgz` and `.sha256`. `KEYSTORE_BUILDER_LABEL` sets the generic builder label
   (default `workstation`; never a person's name).
3. In `app/`: `npm install --ignore-scripts`. It records the new `integrity` in `package-lock.json`.
4. Commit `app/vendor/*`, `app/package.json` and `app/package-lock.json` together, then run the app's Jest. The
   packaging tests fail until the source hash, the lock and the `.sha256` file all match the tarball.

The build runs under the fixed path `/tmp/stationbreak-keystore-pack`: the build embeds the source path in the
binary, so a different path would change every `.so`. With the path fixed, two builds on one machine gave identical
hashes.

## What CI checks (no SDK)

`app/src/keystore/nativeContract.test.ts` (always runs):

- the C++ reports the contract version of `keystoreContract.ts`, registers exactly its methods (each returning a
  `Promise`), and defines exactly its error codes;
- a rejection is a fixed code and nothing else: no `what()`, no other string;
- every entry point goes through one helper that holds the mutex and has `catch (...)`;
- `ACCEPT_SOFTWARE_KEYSTORE` is `false` and is enforced by the one function every key call goes through;
- only `getMostSecurePrivateKeystore` is used; the IV comes only from `ICrypto.getRandom(12)`, once per seal;
- the key is AES-256, GCM, `exportable(false)`, under a fixed alias.

`app/src/keystore/nativePackaging.test.ts`:

- always: the source hash ignores line endings and covers the git-tracked native files and the contract file;
- when the tarball exists, or `package.json` or the lock names it, every check runs and a mismatch **fails**: the
  `.so` for each arch in Debug and Release; `BUILD.json` with the same `sourceSha256` as the files in the commit and
  the same contract version; the lock's `integrity` equal to the tarball's sha512; `package.json` and the lock naming
  the same file; no `preinstall`/`install`/`postinstall`/`prepare`, `bin`, `dependencies` or
  `optionalDependencies` in the tarball's `package.json`; no root `binding.gyp`; at most 3 MB; the `.sha256` file
  equal to the real hashes of the tarball and each `.so`; the installed copy equal to the tarball;
- when it does not exist and nothing names it, the checks are skipped and one test says so.

## Trade-offs

- **The binary is built on a workstation, not in CI.** CI has no SDK, so the tarball is checked in. The
  `sourceSha256` proves the binary was built from the source in the same commit. It does not prove where the binary
  came from: whoever builds it could put anything in it. The controls are review of `app/vendor/**`, the checked-in
  hashes (so a change to the binary is a visible diff), no install scripts, no JS, and the rebuild below.
- **Rebuild on a second machine before a release.** Build the same commit with `scripts/pack-keystore.sh` on another
  machine (same SDK version, same fixed build path) and compare `.sha256` files. A match shows the binary comes from
  the source. If it differs, the release notes record "not reproducible" and say why, if known.
- **Proposed `CODEOWNERS`** (not added, and no repo setting changed: the owner decides, and it needs branch
  protection to bind):

  ```
  /app/vendor/**               @PCritchfield
  /native/**                   @PCritchfield
  /scripts/pack-keystore.sh    @PCritchfield
  ```

- **No `badTag` mapping yet.** The IDL declares no error for a tag failure. Until device check 3 names the type
  `decrypt` throws, a failed authentication ends as `failed` (transient: nothing is deleted).
- **The key's length cannot be read back.** The IDL has no key-length query, so AES-256 is guaranteed by creating the
  key that way, not re-checked on a key found. The spec check on a found key covers its type (`keyInvalid`),
  non-exportability (`keyInvalid` when exportable; `failed` when the key cannot say) and its purposes.
- **A missing keystore component counts as no keystore** (`unavailable`), like the three getter errors.

## What was and was not checked

Checked here, with the SDK 2.0.13986 and no device:

- the module compiles and links for aarch64, armv7 and x86_64, Debug and Release (the six `.so` in the tarball);
- the app's Debug build with the tarball installed produces a vpkg per arch that contains `libStationBreakKeystore.so`
  (autolinking works at build time);
- the base64 code was run on the host against known vectors, malformed inputs, size limits and a round trip;
- the Jest tests above, including that each rule fails when the C++ is changed to break it.

## Device-only checks (design section 7; wait for the owner's go)

The PR is **unverified on device** until these are done. Synthetic or throwaway test-server data only; no token, URL
or address is logged.

1. `available()` on a stick, and the level (`tee` or `software`).
2. Seal then open round-trips a synthetic blob.
3. A flipped ciphertext byte and a changed AAD are refused, and **which exception type** `decrypt` throws (this fills
   in `badTag`).
4. The session restores across an app restart and a device reboot.
5. After a reinstall: no key, or a restore that fails closed and clears.
6. Sign-out, then a restart: sign-in, and no blob.
7. A token revoked on the test server: cleared at the next launch.
8. The test server offline at launch: sign-in, and the blob survives.
9. The seal, open and probe times on the floor stick. These set `NATIVE_TIMEOUT_MS` and check `RESTORE_DEADLINE_MS`.
10. A Release vpkg has the module linked. A debug build of the same commit shows no `keystore:module-missing` (the
    trace is `traceError` in `app/src/keystore/index.ts`; a release build prints nothing, so this check reads the
    vpkg and the debug log).
11. Whether `crypto.getRandomValues` exists on the stick's Hermes (for the device ID).
12. **Non-export:** the key's exportability reads false, and an export attempt fails. Also whether the key answers
    `IKeyWithExportability` at all: if it does not, the module refuses it (`failed`) and nothing is sealed.
13. **Cross-app isolation:** a second test app with another package ID cannot get the key by its alias.
