# Design: the session token in secure storage (issue #60)

Owner decision (2026-11-12, #60): option 1. A small native turbo module over the OS keystore seals the session; the
ciphertext lives in AsyncStorage. No plaintext at rest, ever. Spike: `docs/spikes/vega-keystore.md` (PR #61).

Reference read (pinned `ea9c698`, read only): `data/settings/.../keystore/BlobCodec.kt`, `KeystoreSecretStore.kt`,
`BlobCodecTest.kt`; `core/domain/.../SecretStore.kt`, `SessionRepository.kt`; `core/model/.../Secrets.kt`.

## 1. The port: reuse what core already has

`packages/core/src/ports/secretStore.ts` already ports the reference `SecretStore` (async `save`/`load`/`clear`,
results `success | failure`, a failure carries nothing) and `InMemorySecretStore`. No new port. Its contract stands:
no call throws for a storage fault, no value is ever logged, no plaintext fallback, a load failure means "signed out
for now", never "wipe". `StoredDeviceIdProvider` (core) already uses it.

Two implementations:

- `InMemorySecretStore` (core): tests, and every build where the keystore is unavailable. Today's behaviour.
- `KeystoreSecretStore` (new, `app/src/secrets/keystoreSecretStore.ts`): the native module seals and opens; the blob
  goes to AsyncStorage. App lane, because it imports React Native and the native module (core may not).

## 2. Blob format and AAD (match `BlobCodec.kt`)

- Blob: `[version=1][ivLength=12][iv: 12 bytes][ciphertext + 16-byte GCM tag]`.
- AAD: `[1][12]` + UTF-8 of the **store key** (`"session"`), so a changed header or a blob moved to another key fails.
- Decode returns nothing for a wrong version, a wrong IV length, or fewer than 2 + 12 + 16 bytes.
- AsyncStorage key: `stationbreak.secret.` + hex SHA-256 of the store key (reference `fileName`), so no key name is
  in storage. The store keys are a fixed set (`session`, the device-ID key), so the hashes are constants, checked by
  a test against Node's `crypto`. An unknown key returns failure, fail-closed. The value is the blob in base64.
- `BlobCodec` is pure, so it goes in core (`packages/core/src/primitives/blobCodec.ts`), with `BlobCodecTest.kt`
  ported case by case.
- Session JSON inside the seal: the reference `SessionRepository.Blob`, version 1: `version`, `userId`, `token`,
  `serverId`, `address`, `acknowledgement`. That is exactly `StoredSession`: no user name, no server name, no admin
  flag (read again on resume). Decoded strictly. Anything unreadable or of another version is treated as none.

## 3. Session persistence

`SessionRepository` is ported to core (`packages/core/src/ports/sessionRepository.ts`, beside `deviceId.ts`) over
`SecretStore` + `MediaServer`, without the reference `AccountCache` (Vega has no saved library). Its tests come from
`SessionRepositoryTest.kt`. `SessionService` (app) calls it. `SessionHolder` stays the one in-memory holder.

- **Write:** after a sign-in succeeds and `holder.set` accepts the session (password and Quick Connect alike).
  Sign-in reports `ok` whether or not the write lands; a failed write means the session lives in memory only (a debug
  trace gets the fixed word `notsaved`). It is also written back when a resume adopted an `http` to `https` address.
- **Read at launch:** App mount calls `service.restore()`. The sign-in screen shows at once: restore never blocks
  sign-in. `restore` counts as a sign-in attempt, so if the user starts one, or picks demo data, a late restore is
  dropped. It is **not** revoked, because resume reuses the stored token. A confirmed restore goes into
  `holder.set`, and the existing `watchSessions` path starts the load. Nothing is held until the server confirms:
  never a half session.
- **Restore outcomes** (the reference's):
  - The store fails to load (transient) → signed out for now, blob kept.
  - Nothing stored → sign-in.
  - The blob is unreadable or of an unknown version → cleared, sign-in.
  - Inside the store: a bad tag, a bad header, a wrong AAD → that blob deleted. A missing or wrong key → key and
    blobs deleted (§1). Both surface as failure or none, so → sign-in.
  - `resume` → `SessionExpired` (a 401) or `ServerMismatch` → cleared, sign-in. The mismatch check runs before the
    token is sent (core `resume`, R1).
  - `resume` → offline, timeout, other → **blob kept**, sign-in shown. The next launch retries. A new sign-in
    overwrites the blob.
- **Clear:** `signOut` clears the store, then revokes (reference order). So does an expiry during a load or playback,
  which already calls `service.signOut()` (`App.tsx`).
- **Change:** `SessionService.close()` (App unmount) must stop signing out. It drops the in-memory session only.
  Otherwise every exit would revoke the stored token. Late sign-ins after `close` are still revoked.
- **Ordering:** `KeystoreSecretStore` runs every call on one promise chain (the reference's process-wide `LOCK`). A
  sign-out that follows a pending save therefore runs after it and cannot be undone by it.
- **Device ID:** `memoryDeviceIds()` moves to the same store, so a restored token comes back with the device ID it
  was issued to (reference behaviour; `StoredDeviceIdProvider` is unchanged).

## 4. Keystore unavailable (virtual device, no keystore)

Feature detection picks `InMemorySecretStore` when either is true:

- `TurboModuleRegistry.get("StationBreakKeystore")` returns null (module not linked);
- the module's `available()` resolves false, i.e. every private-keystore getter threw, as on the virtual device.

That is the current behaviour: a restart signs out. Plaintext is never written. Picking the in-memory store is a
startup decision, not a per-call fallback: a keystore that faults later returns failure.

**REE note for the owner:** `getMostSecurePrivateKeystore` returns a TEE keystore where the device has one, else a
software (REE) keystore. The key is still non-exportable and app-scoped, but it is not hardware-bound. This design
accepts either. A debug trace reports the level as a fixed word (`tee`/`software`) for the device check. See the
open question in the reply.

## 5. The native module (`StationBreakKeystore`)

The spike module (`spike/keystore/module/`) is generated from the SDK `idl-turbo-module` template, with the same IDL
imports (`com.amazon.kepler.keystore`, `.crypto`, `.security`, `com.amazon.apmf`). The changes from the spike:

- The key alias is a constant in C++, not passed from JS. AES-256, GCM, encrypt and decrypt purposes,
  `exportable(false)`. A 12-byte IV per seal, from the crypto component if it offers one, else `/dev/urandom`.
- Promise methods (codegen supports `PromiseTypeAnnotation`):
  - `available()`
  - `seal(plainB64, aadB64)` → `{ivB64, ctB64}`
  - `open(ivB64, ctB64, aadB64)` → `plainB64`
  - `deleteKey()`
  - `securityLevel()`
- Errors are fixed codes only (`unavailable | keyMissing | keyInvalid | badTag | failed`). No `e.what()` and no
  stage text (the spike's `jerr` goes). The TS side maps codes to the reference's KEY / BLOB / TRANSIENT severities.
- Plaintext buffers are zeroed after use in C++. On the JS side the token crosses the bridge as base64 once per
  seal or open, and is never logged.

**Location (proposed):** `native/keystore/`, outside the root npm workspace and `app/`'s install. CI cannot build
it, and `app/` must still `npm ci` and test without it. The JS spec (`app/src/secrets/nativeKeystore.ts`) uses the
non-enforcing `TurboModuleRegistry.get`, so typecheck and Jest never need the native package. How the device build
links it is decided in phase 2. The spike used a packed tarball, because a `file:` directory link fails in Metro.

**Off-device (here, Vega SDK installed):** the TS spec, wrapper and all JS logic (typecheck, Jest); the C++ built for
aarch64, armv7 and x86_64 with `vega`, as the spike did; the app built with the module linked; on the virtual device,
only that `available()` is false and the app falls back. **Device only:** everything in §7.

## 6. Tests and the files that change

- **Core:** `blobCodec.test.ts` (from `BlobCodecTest`); `sessionRepository.test.ts` (from `SessionRepositoryTest`:
  save, every restore outcome, signOut order, write-back). The existing `secretStore` tests stand.
- **`keystoreSecretStore.test.ts`** (fake native module, AsyncStorage mock): round trip; module absent or
  `available()` false → in-memory; corrupt blob or bad header → blob deleted, none; wrong AAD or blob copied to
  another key → `badTag`, deleted; `keyMissing` → key and blobs deleted; seal refused → failure, nothing written;
  AsyncStorage write rejects → failure; `clear` fails → failure, next load retries; concurrent save and clear stay in
  order; no call throws; nothing written contains the token, its base64 or its UTF-8 bytes.
- **`sessionService.test.ts`:** write after sign-in; `signOut` clears then revokes; `close` neither clears nor
  revokes; a superseded restore is neither held nor revoked; an `Unavailable` restore keeps the blob.
- **Files that change:** `app/src/session/sessionService.ts` (restore, persist, clear, close); `session/client.ts`
  (store selection, device ID); `App.tsx` (wiring only: restore at mount); `noStorage.test.ts` (AsyncStorage allowed
  only in `app/src/secrets/keystoreSecretStore.ts`; the scan of `session/`, `signin/`, `data/` stays; the end-to-end
  check asserts no plaintext instead of no calls); the "in memory only" comments in `sessionHolder.ts`, `liveBack.ts`
  and `docs/known-limitations.md`. No new app dependency (AsyncStorage is already there). No UI file changes:
  `SignInScreen.tsx` and the styles are untouched.

## 7. Device-only checks for #60 (wait for Phil's go)

1. `available()` on a real stick, and which security level (`tee` or `software`).
2. A key is created; seal then open round-trips a synthetic blob.
3. A flipped ciphertext byte and a changed AAD are refused (`badTag`).
4. Persistence: the session restores across an app restart and a device reboot.
5. After a reinstall: the key and the blob are gone, or the blob fails closed and is cleared.
6. Sign-out, then a restart → the sign-in screen, and storage holds no blob.
7. A token revoked on the test server → the next launch clears it and shows sign-in.
8. The test server offline at launch → sign-in shown; the blob survives to the next launch.
9. The seal and open time on the floor stick (the launch budget).

Synthetic or throwaway test-server data only. No token, URL or address is logged in any check.
