# Design: the session token in secure storage (issue #60)

Owner decision (2026-11-12, #60): option 1. A small native turbo module over the OS keystore seals the session; the
ciphertext lives in AsyncStorage. No plaintext at rest, ever. Spike: `docs/spikes/vega-keystore.md` (PR #61).
Revised after a crew:security review (CONCERN).

Reference (pinned `ea9c698`, read only, `git -C ../stationbreaktv show ea9c698:<path>`), diffed against §2 and §3:

- `data/settings/src/main/kotlin/tv/stationbreak/data/settings/keystore/BlobCodec.kt`
- `data/settings/src/main/kotlin/tv/stationbreak/data/settings/keystore/KeystoreSecretStore.kt`
- `data/settings/src/test/kotlin/tv/stationbreak/data/settings/keystore/BlobCodecTest.kt`
- `core/domain/src/main/kotlin/tv/stationbreak/core/domain/SessionRepository.kt`
- `core/domain/src/main/kotlin/tv/stationbreak/core/domain/SecretStore.kt`

Native API (SDK 2.0.13986): `KeplerCryptoInterface` `keystore.idl` and `crypto.idl`.

## 1. The port: reuse what core already has

`packages/core/src/ports/secretStore.ts` already ports the reference `SecretStore` (async `save`, `load` and
`clear`; results are `success | failure`, and a failure carries nothing) and `InMemorySecretStore`. No new port. Its
contract stands:

- no call throws for a storage fault;
- no value is ever logged;
- no plaintext fallback;
- a load failure means "signed out for now", never "wipe".

The implementations:

- **`InMemorySecretStore` (core):** tests.
- **`KeystoreSecretStore` (new, `app/src/secrets/keystoreSecretStore.ts`):** the native module seals and opens; the
  blob goes to AsyncStorage.
- **`FallbackSecretStore` (new, app):** used when the keystore is unavailable (§4). Values are held in memory.
- **`LazySecretStore` (new, app):** the one store the app hands out. Its first call awaits the one-time selection
  (§4), then forwards every call to the chosen store. `StoredDeviceIdProvider` and the session both use it, so
  `restore` loads the device ID through it before `resume`, and a restored token comes back with the device ID it was
  issued to.

## 2. Blob format and AAD (`BlobCodec.kt`, unchanged)

- **Blob:** `[VERSION=1][IV_LENGTH=12][iv][ciphertext + tag]`, where `TAG_LENGTH=16` and the header is 2 bytes.
  `decode` returns nothing for a wrong version, a wrong IV length, or fewer than `2 + 12 + 16` bytes.
- **AAD:** `[1][12]` + UTF-8 of the **store key** (`"session"`), not the keystore alias.
- **AsyncStorage key:** `stationbreak.secret.` + the lowercase hex SHA-256 of the store key (`fileName`). The store
  keys are a fixed set (`session` and the device-ID key), so the hashes are constants, checked by a test against
  Node's `crypto`. An unknown key fails. The value is the blob in base64.
- **Where:** `BlobCodec` goes in core (`packages/core/src/primitives/blobCodec.ts`), with every case of
  `BlobCodecTest.kt` ported.

Store behaviour, from `KeystoreSecretStore.kt`:

- `save` on a missing key first deletes every leftover blob, then creates the key; a key that is not ours is a key
  fault.
- `load` with no blob returns none and never touches or creates the key.
- `clear` never decrypts.
- A key fault deletes the key and every blob.
- A blob fault (only while decrypting) deletes that blob.
- Anything else is transient and deletes nothing.
- One promise chain covers every call, as the reference's `LOCK` does.

The **IV** is native-only: `ICrypto.getRandom(12)`. If it throws, `seal` fails, with no `/dev/urandom` fallback and
nothing written.

## 3. Session persistence (`SessionRepository.kt`)

`SessionRepository` is ported to core (`packages/core/src/ports/sessionRepository.ts`) over `SecretStore` and
`MediaServer`, with tests from `SessionRepositoryTest.kt`. The departures from the reference:

- no `AccountCache` (Vega has no saved library);
- no `verify` (no background worker);
- no comparison with a `configured` address (Vega keeps none). `resume` probes the stored address and refuses a
  different server ID (R1);
- `acknowledgement` is always written as `null`, an owner-reversible choice. A restore of an `http` session then
  fails `CleartextNotConfirmed`, is treated as not fatal (blob kept), and sign-in shows.

The session JSON (`Blob`, version 1) holds `version`, `userId`, `token`, `serverId`, `address` and `acknowledgement`:
no user name, no server name, no admin flag. Unreadable JSON or another version → cleared.

**Guards.** Every repository call takes a `stillWanted: () => boolean`. The repository runs its store calls on its
own chain and calls `stillWanted()` inside that chain, immediately before each `save` or `clear`. If it is false,
nothing is written or cleared.

**Write.** After `holder.set` accepts a session, `SessionService` calls `save` with the guard
`gen === this.generation`, where `generation` is a counter on `SessionService`. Sign-in reports `ok` whether or not
the write lands (a failed write leaves the session in memory only; the trace word is `notsaved`).

**Restore at launch.** App mount calls `service.restore()`, which is a sign-in attempt. The sign-in screen shows at
once. Every write or clear that a restore makes is guarded by `isCurrent(attempt)`: the `http`→`https` write-back,
the clear of an unreadable blob, and the `SessionExpired`/`ServerMismatch` clear. If the user starts a sign-in or
picks demo data, the restore is dropped: it writes nothing, clears nothing, holds nothing and revokes nothing.
`resume` reuses the stored token, so revoking would kill it. Only a confirmed session reaches `holder.set`, so there
is never a half session.

| Restore finds                                          | Result                         |
| ------------------------------------------------------ | ------------------------------ |
| store load fails (transient)                           | sign-in; blob kept             |
| nothing stored                                         | sign-in                        |
| unreadable or other-version JSON                       | cleared (guarded); sign-in     |
| bad header or tag (store) / missing or wrong key       | store deletes blob / key+blobs |
| `resume` → `SessionExpired` (401) or `ServerMismatch`  | cleared (guarded); sign-in     |
| `resume` → offline, timeout, `CleartextNotConfirmed`…  | sign-in; blob kept             |
| `resume` → ok, address upgraded                        | written back (guarded); held   |

**Sign-out** (`signOut`, and an expiry during a load or playback, which already calls it). In order:

1. `generation++`.
2. `holder.clear()`, synchronously. It returns the session it dropped.
3. `await` the store clear.
4. Revoke the token of the session that `holder.clear()` returned. The revoke runs even if the clear failed.

A save already queued checks its guard after step 1, so it writes nothing, and no blob is left. This is the reference
order (clear, then revoke), plus the guard.

**`close()`** (App unmount) drops the in-memory session and bumps `generation`. It does not clear the store and does
not revoke. Late sign-ins are still revoked.

Two behaviours stay **by design**:

- Back after a failed load (offline included) signs out (`leave.ts`): the user chose to leave that server.
- An older blob put back by someone with the app's data (rollback or replay) is accepted, as low risk: its token
  must still pass `resume`, which rejects a revoked one.

## 4. Store selection; keystore unavailable

The one-time selection, at the first call to `LazySecretStore`, picks:

- **the fallback** when `TurboModuleRegistry.get("StationBreakKeystore")` is null, or `available()` resolves false;
- **`KeystoreSecretStore`** otherwise.

`available()` probes the same pinned getter that `seal` and `open` use, `getMostSecurePrivateKeystore`. No other
getter is tried.

A false `available()` at one launch never decrypts, rewrites or migrates the existing blob. The fallback holds values
in memory, and its `save` and `clear` remove the ciphertext key with `removeItem`, which needs no key. So a sign-in or
sign-out on such a launch can't let an older session come back on the next launch. Its `load` never reads
AsyncStorage. Plaintext is never written.

**REE (owner decision pending, Phil).** On a stick with no TEE, `getMostSecurePrivateKeystore` returns a software
keystore. One constant, `ACCEPT_SOFTWARE_KEYSTORE = true`, in the native module's TS wrapper, accepts it and records
the level (a fixed word, `tee` or `software`) in a debug trace. Set it to false and a software keystore makes
`available()` false.

## 5. The native module (`StationBreakKeystore`)

The module is built from the SDK `idl-turbo-module` template, with the spike's IDL imports. The key alias is a C++
constant. The key is AES-256-GCM, with encrypt and decrypt purposes and `exportable(false)`.

The Promise methods:

- `available()`
- `seal(plainB64, aadB64)` → `{ivB64, ctB64}`
- `open(ivB64, ctB64, aadB64)` → `plainB64`
- `deleteKey()`
- `securityLevel()`

**Error surface.** Every JSI entry point is one `try { ... } catch (...)`, covering argument checks and base64
decoding too. It rejects with a fixed code only, never `what()` and never a type name; the spike's `jerr` goes. The
TS wrapper maps every rejection, and every thrown value, to the result type. It never rethrows, logs or traces the
error object. Plaintext vectors are zeroed in C++. Hermes strings cannot be zeroed: the token's JS string and its
base64 live until the garbage collector collects them, and that is accepted.

**Classification** (from the IDL; every other exception is `failed`):

| Code          | Raised for                                                                                                                                                                                                                                          | Severity                                |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `unavailable` | `NotSupportedError`, `NoSuchKeystoreError` or `SecurityError` from the pinned getter, or a software keystore when not accepted                                                                                                                      | selection only                          |
| `keyMissing`  | `keystore::NoSuchKeyError` from `getKey`                                                                                                                                                                                                            | key: delete the key and blobs           |
| `keyInvalid`  | the key is present but fails the spec check (not an `ISymmetricKey`, not AES-256, or exportable), checked in C++ and not an exception; the reference's `matchesSpec`                                                                                 | key: delete the key and blobs           |
| `badTag`      | the exception type that `IDecryptionContext::decrypt` throws for a GCM tag failure. **The IDL declares none**, so this mapping is empty until device check 3 names the type. Until then a tampered blob is `failed`, and the next sign-in overwrites it. | blob: delete that blob                  |
| `failed`      | everything else, including `DuplicateKeyError`, `KeyFormatError`, `InvalidArgumentError`, a `getRandom` failure, and anything caught only by `catch (...)`                                                                                                                          | transient: delete nothing, keep every blob |

A bad blob header is a blob fault in TS (`BlobCodec.decode`); it never reaches native code.

**Location (proposed):** `native/keystore/`, outside the root workspace and `app/`'s install. The JS spec
(`app/src/secrets/nativeKeystore.ts`) uses the non-enforcing `TurboModuleRegistry.get`, so CI's `npm ci`, typecheck
and Jest never need the native package. Linking it into the device build is decided in phase 2 (the spike used a
tarball, because a `file:` directory link fails in Metro).

**Off-device:** all the JS, plus a `vega` build of the C++ for aarch64, armv7 and x86_64 and of the app; on the
virtual device, only the fallback path. **Device only:** §7.

## 6. Tests and the files that change

### Core

- **`blobCodec.test.ts`:** every `BlobCodecTest` case.
- **`sessionRepository.test.ts`:** from `SessionRepositoryTest`, plus:
  - a guard that is false at write time → nothing saved or cleared;
  - `acknowledgement` written as null;
  - an `http` restore gives `CleartextNotConfirmed` and keeps the blob.

### `keystoreSecretStore.test.ts` (fake module, AsyncStorage mock)

- the round trip;
- a missing key on save → leftovers deleted, then created;
- a load with no blob → no key call;
- a corrupt header → that blob deleted;
- a wrong AAD, or a blob copied to another key, with `badTag` → deleted;
- `keyMissing` or `keyInvalid` → key and blobs deleted;
- `failed` on every method → nothing deleted;
- a seal refused or the RNG failing → nothing written;
- AsyncStorage rejects → failure;
- a failed `clear` → retried on the next load;
- concurrent calls stay in order;
- no call throws;
- nothing stored contains the token, its base64 or its UTF-8 bytes;
- **error leak:** the fake module throws an `Error` whose message holds a synthetic token. The text reaches no result,
  trace, console call or storage call.

### Selection

- `LazySecretStore` decides once, with concurrent first calls;
- the device ID is loaded through it before `resume`;
- `available()` false → the existing blob is never read, and is removed only on save or clear;
- with `ACCEPT_SOFTWARE_KEYSTORE` false, `software` → the fallback.

### `sessionService.test.ts`

- **save versus sign-out:** a save has started, sign-out runs before it reaches the store, and no blob is left;
- **sign-out order:** the holder is cleared synchronously, then the store clear, then the revoke of the returned
  token; the revoke still runs when the clear fails;
- **superseded restore:** overtaken by a sign-in or by demo data, it never writes, clears, holds or revokes. This is
  tested for the write-back, the unreadable clear, and the `SessionExpired` and `ServerMismatch` clears;
- `close` neither clears nor revokes;
- an offline restore keeps the blob.

### Files that change

- **`app/src/session/sessionService.ts`:** generation, restore, persist, sign-out order, close.
- **`sessionHolder.ts`:** `clear()` returns the dropped session; the "in memory" comment goes.
- **`client.ts`:** `LazySecretStore`, the device ID.
- **`App.tsx`:** wiring only, restore at mount.
- **`noStorage.test.ts`:**
  - AsyncStorage is allowed only in `app/src/secrets/`;
  - the scan of `session/`, `signin/` and `data/` stays;
  - the end-to-end check asserts no plaintext.
- **Comments:** `liveBack.ts`, `docs/known-limitations.md`.

There is no new app dependency and no UI file changes.

## 7. Device-only checks for #60 (wait for Phil's go)

1. `available()` on a stick, and the security level (`tee` or `software`).
2. A key is created; seal then open round-trips a synthetic blob.
3. A flipped ciphertext byte and a changed AAD are refused, and **which exception type** `decrypt` throws (this fills
   in `badTag`).
4. The session restores across an app restart and a device reboot.
5. After a reinstall: the key and the blob are gone, or the restore fails closed and is cleared.
6. Sign-out, then a restart → the sign-in screen, and no blob.
7. A token revoked on the test server → the next launch clears it.
8. The test server offline at launch → sign-in shown, and the blob survives.
9. The seal and open time on the floor stick.

Synthetic or throwaway test-server data only. No token, URL or address is logged.
