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
  and `nativeContract.test.ts` greps the C++ for each one (see "What CI checks").
- `scripts/pack-keystore.sh` builds and packs. `scripts/keystoreVendor.js` holds the hashes and the packaging facts (the
  budget, the allowlist, the stub; one copy, used by the script and by the tests).
- `app/vendor/stationbreak-keystore.tgz` and `.sha256` are checked in. `app/package.json` takes the tarball as
  `file:vendor/stationbreak-keystore.tgz`, so every app build autolinks it.

## Changing the native code

Needs the Vega SDK (`source ~/vega/env`, so `vega` is on `PATH`), node, npm, git and tar. Any change under
`native/keystore/`, to `keystoreContract.ts` or to `scripts/pack-keystore.sh` makes the tarball stale (it changes
`sourceSha256`), so:

1. Commit the source change. The script builds from `git archive HEAD` and refuses a dirty tree, so `sourceSha256`
   always describes committed files.
2. Run `scripts/pack-keystore.sh`. It builds Debug and Release for aarch64, armv7 and x86_64, drops the `.so.debug`
   symbol files, writes `BUILD.json`, packs with `npm pack --ignore-scripts`, enforces the 3 MB budget and writes
   `app/vendor/stationbreak-keystore.tgz` and `.sha256` (one line per `.so`, and one for `tm-manifest.json`). `KEYSTORE_BUILDER_LABEL` sets the
   generic builder label (default `workstation`; never a person's name).
3. In `app/`: `npm install --ignore-scripts`. It records the new `integrity` in `package-lock.json` and refreshes
   `node_modules/@stationbreak/keystore`.
4. Make **one combined commit** of `app/vendor/*`, `app/package.json` (only when the dependency is first added) and
   `app/package-lock.json`, then run the app's Jest. The packaging tests fail until the source hash, the lock, the
   `.sha256` file and the installed copy all match the tarball.

The build runs under the fixed path `/tmp/stationbreak-keystore-pack`: the build embeds the source path in the
binary, so a different path would change every `.so`. With the path fixed, two builds on one machine gave identical
hashes.

Every rebuild commits a new binary tarball (about 1.7 MB) to git history; it does not delta-compress. Rebuild when the
source changes, not on every branch update.

### If the packaging test fails

| Symptom                                                                 | Cause and fix                                                                                          |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `BUILD.json ... sourceSha256` mismatch                                  | The tarball is stale: the source changed after the build. Commit, then `scripts/pack-keystore.sh`.      |
| "exists" fails, or `npm ci` in `app/` fails with `ENOENT` on the tarball | The tarball is absent: it was not committed, or the dependency was added without it. Pack and commit it. |
| `integrity` mismatch                                                    | The lock is stale after a re-pack. Run `npm install --ignore-scripts` in `app/` and commit the lock.   |
| `.sha256` mismatch                                                      | The `.sha256` was not regenerated with the tarball. Re-run the script, commit both together.            |
| "is what is installed" fails                                            | `app/node_modules` is stale. Run `npm ci` (or `npm install --ignore-scripts`) in `app/`.                |
| Entry list differs, or a path appears inside a `.so`                    | Something other than the script wrote the tarball. Rebuild with the script; do not edit the tarball.    |

## Release checklist

Before every release that ships the native module, on a **second machine**:

1. Check out the release commit. Install the SDK version named in `BUILD.json` (`sdkVersion`); `--verify` refuses to run
   with any other.
2. Run `scripts/pack-keystore.sh --verify`. It rebuilds the commit at the same fixed path and compares each `.so`'s
   sha256 (and `tm-manifest.json`'s) with `app/vendor/stationbreak-keystore.sha256`. It writes nothing.
3. Record the result (the commit, the SDK version, "reproducible" or "NOT reproducible") in the release notes.

**A mismatch blocks the release**, unless the owner records an explicit waiver in the release notes, with the reason.
There is no other way past it. A match shows the binary comes from the source; it does not make the second machine
trustworthy.

## What CI checks (no SDK)

`app/src/keystore/nativeContract.test.ts` (always runs). These are regular-expression checks over the C++ **source**.
They stand in for host unit tests, which cannot run because the module needs the SDK headers, and they are kept to
the invariants, not to the code's shape:

- the C++ reports the contract version of `keystoreContract.ts`, registers exactly its methods with their arity (each
  returning a `Promise`), sets exactly the result keys and status values of the contract, and defines exactly its error
  codes;
- a rejection is a fixed code and nothing else: no `what()`, no other string;
- every entry point goes through one helper that holds the mutex and has `catch (...)`;
- `ACCEPT_SOFTWARE_KEYSTORE` is `false` and is enforced by the one function every key call goes through;
- only `getMostSecurePrivateKeystore` is used; the IV comes only from `ICrypto.getRandom(12)`, once per seal;
- the key is AES-256, GCM, `exportable(false)`, under a fixed alias.

`app/src/keystore/nativePackaging.test.ts`:

- the source hash ignores line endings and covers the git-tracked native files, the contract file and
  `scripts/pack-keystore.sh`; no tracked source file has `export-ignore` or `export-subst` (the build is from
  `git archive`); the contract version is read from `keystoreContract.ts` the way the pack script reads it;
- the tarball exists, and `package.json` and the lock name it. Every check below runs always, and a mismatch **fails**
  (there is no skip): the `.so` for each arch in Debug and Release; `BUILD.json` with the same `sourceSha256` as the
  files in the commit and the same contract version; the lock's `integrity` equal to the tarball's sha512 (this is
  what pins the tarball); the tarball's entry list equal to an exact allowlist (no extra file, no extra `.so`), its
  `package.json` and `react-native.config.js` byte-equal to the copies in `native/keystore/`, and `dist/index.js`
  exactly the stub the script writes; no `preinstall`/`install`/`postinstall`/`prepare`, `bin`, `dependencies` or
  `optionalDependencies`; no root `binding.gyp`; at most 3 MB; no `/home/`, `/root/`, `/Users/` or Windows user-folder path inside any `.so`; the
  `.sha256` file equal to the real hashes of each `.so` and of `tm-manifest.json`; the installed copy (`BUILD.json`, `package.json`,
  `react-native.config.js`, `dist/index.js` and each `.so`) equal to the tarball.

## Trade-offs

- **The binary is built on a workstation, not in CI.** CI has no SDK, so the tarball is checked in. The
  `sourceSha256` proves the binary was built from the source in the same commit. It does not prove where the binary
  came from: whoever builds it could put anything in it. The controls are review of `app/vendor/**`, the checked-in
  hashes (so a change to the binary is a visible diff), no install scripts, no JS, and the rebuild below.
- **The release gate** (`--verify` on a second machine, above) is what links the binary back to the source.
- **Open owner task: `CODEOWNERS`.** Not added by this PR, and no repo setting is changed. The owner must land the
  file **and** turn on branch protection with "require review from code owners"; until both are done nothing binds.
  The proposed entries:

  ```
  /app/vendor/**               @PCritchfield
  /native/**                   @PCritchfield
  /scripts/pack-keystore.sh    @PCritchfield
  ```

- **Unverified residual: which thread runs the promise executor.** The module does its keystore work inside the
  `Promise` executor, under the mutex, and adds no thread of its own. If the executor runs on the JS thread, a hung
  keystore blocks the JS thread, and the TS timeout (`NATIVE_TIMEOUT_MS`) cannot fire. Device check 9 finds out. If it
  is the JS thread, the fix is to dispatch the work to a worker thread that holds the `shared_ptr<Promise>` and settles
  it from there. Until then this is an open risk, not a handled one.
- **No `badTag` mapping yet.** The IDL declares no error for a tag failure. Until device check 3 names the type
  `decrypt` throws, a failed authentication ends as `failed` (transient: nothing is deleted). So **a corrupt or tampered
  blob fails as `failed` on every launch, and the restore keeps failing, until the next sign-in overwrites it.** That is
  accepted for now; the bounded-retry and provisional-mapping options are deferred.
- **The key's length cannot be read back.** The IDL has no key-length query, so AES-256 is guaranteed by creating the
  key that way, not re-checked on a key found. The spec check on a found key covers its type (`keyInvalid`),
  non-exportability (`keyInvalid` when exportable; `failed` when the key cannot say) and its purposes.
- **Both `IKeyWithExportability` and `IKeyWithPurpose` must answer.** A found key that cannot state its
  exportability or its purposes is refused as `failed` (nothing deleted, nothing sealed); one that states the wrong
  ones is `keyInvalid`. An empty AAD is refused as `failed` in `seal` and `open`.
- **Unwiped plaintext copies.** Plaintext vectors and the plaintext argument are zeroed; copies in the APMF
  marshalling and IPC buffers and in `std::string` copies the runtime makes (small-string storage included) are not,
  nor are Hermes strings. Accepted (design section 5).
- **A missing keystore component counts as no keystore** (`unavailable`), like the three getter errors.

## What was and was not checked

Checked here, with the SDK 2.0.13986 and no device:

- the module compiles and links for aarch64, armv7 and x86_64, Debug and Release (the six `.so` in the tarball);
- the app's Debug build with the tarball installed produces a vpkg per arch that contains `libStationBreakKeystore.so`
  (autolinking works at build time);
- the base64 code was run on the host against known vectors, malformed inputs, size limits and a round trip;
- the Jest tests above, including that each rule fails when the C++ is changed to break it;
- no `.so` holds a `/home/` or user-name path (the only absolute build path inside is the fixed
  `/tmp/stationbreak-keystore-pack`, plus SDK-relative `/build/private/...` paths).

## Device-only checks (design section 7; wait for the owner's go)

The PR is **unverified on device** until these are done. Synthetic or throwaway test-server data only; no token, URL
or address is logged.

1. `available()` on a stick, and the level (`tee` or `software`).
2. Seal then open round-trips a synthetic blob.
3. A flipped ciphertext byte, a changed AAD and a **truncated tag** (the last 4 bytes of the ciphertext dropped) are
   refused, and **which exception type** `decrypt` throws (this fills in `badTag`). Once the `tagLength` unit is known,
   set it explicitly on both the encryption and the decryption builder (today neither sets it, and `seal` only checks
   that the ciphertext is plaintext plus 16 bytes).
4. The session restores across an app restart and a device reboot.
5. After a reinstall: no key, or a restore that fails closed and clears.
6. Sign-out, then a restart: sign-in, and no blob.
7. A token revoked on the test server: cleared at the next launch.
8. The test server offline at launch: sign-in, and the blob survives.
9. The seal, open and probe times on the floor stick. These set `NATIVE_TIMEOUT_MS` and check `RESTORE_DEADLINE_MS`.
   Also **which thread runs the promise executor**: if it is the JS thread, the TS timeout cannot fire on a hung
   keystore, and the work must move to a worker thread (see the residual above).
10. A Release vpkg has the module linked. A debug build of the same commit shows no `keystore:module-missing` (the
    trace is `traceError` in `app/src/keystore/index.ts`; a release build prints nothing, so this check reads the
    vpkg and the debug log).
11. Whether `crypto.getRandomValues` exists on the stick's Hermes (for the device ID).
12. **Non-export:** the key's exportability reads false, and an export attempt fails. Also whether the key answers
    `IKeyWithExportability` at all: if it does not, the module refuses it (`failed`) and nothing is sealed.
13. **Cross-app isolation:** a second test app with another package ID cannot get the key by its alias.
