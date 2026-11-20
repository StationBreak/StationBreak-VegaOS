# Design: the session token in secure storage (issue #60)

Owner decision (2026-11-12, #60): option 1. A small native turbo module over the OS keystore seals the session; the
ciphertext lives in AsyncStorage. No plaintext token at rest, ever. Spike: `docs/spikes/vega-keystore.md` (PR #61).
Revised after crew:security (CONCERN) and crew:architecture (BLOCK). The PR is labelled **unverified on device**.

Reference (pinned `ea9c698`, read only, `git -C ../stationbreaktv show ea9c698:<path>`):

- `data/settings/src/main/kotlin/tv/stationbreak/data/settings/keystore/BlobCodec.kt`
- `data/settings/src/main/kotlin/tv/stationbreak/data/settings/keystore/KeystoreSecretStore.kt`
- `data/settings/src/test/kotlin/tv/stationbreak/data/settings/keystore/BlobCodecTest.kt`
- `core/domain/src/main/kotlin/tv/stationbreak/core/domain/SessionRepository.kt`
- `core/domain/src/main/kotlin/tv/stationbreak/core/domain/SecretStore.kt`

Native API: SDK 2.0.13986, `KeplerCryptoInterface` `keystore.idl` and `crypto.idl`.

## 1. Stores

- **The port** is `packages/core/src/ports/secretStore.ts`, the reference `SecretStore`, already in core. It is
  reused unchanged.
- **The plain device store** is `deviceStore()`, `DEVICE_STORE` and `KeyValueStore`. They move from
  `channels/choicesStore.ts` to `app/src/storage/deviceStore.ts`, and `choicesStore.ts` imports them from there. They
  load AsyncStorage lazily, and only if its native module exists (#120, #121). Nothing imports AsyncStorage directly.
- **The session store** comes from `createSessionSecretStore(native, kv)` (`app/src/secrets/`), one factory that
  returns a `SecretStore`. Its first call decides between the keystore path and the fallback path (§4). `kv` is
  `DEVICE_STORE`, injected.
- **The device ID** goes in `DEVICE_STORE` in plain text, through `StoredDeviceIdProvider` over a small adapter (NIT
  taken: the ID is not a secret, and `ADR-0006` uses it only to name the device). So the sealed store holds one key,
  `session`. The device ID never waits on the keystore decision, and a keystore fault can never lose it.

## 2. Blob format (`BlobCodec.kt`, unchanged) and store rules (`KeystoreSecretStore.kt`)

- **Blob:** `[1][12][iv][ciphertext + 16-byte tag]`. Decode refuses a wrong version, a wrong IV length, or fewer than
  30 bytes.
- **AAD:** `[1][12]` + UTF-8 of the store key (`"session"`).
- **Storage key:** `stationbreak.secret.` + the lowercase hex SHA-256 of `"session"`, a constant checked by a test
  against Node's `crypto`. Any other key fails. The value is the blob in base64.
- **Where:** `BlobCodec` goes in `app/src/secrets/blobCodec.ts` (NIT: its only user is the app, so there is no core
  export and no deep import), with every `BlobCodecTest` case ported.
- **The IV** comes only from native code: `ICrypto.getRandom(12)`. If it fails, the seal fails and nothing is
  written.

The rules:

- `save` on a missing key deletes the old blob, then creates the key.
- A key that is not ours is a key fault.
- `load` with no blob returns none and never touches the key.
- A key fault deletes the key and the blob.
- A blob fault, only while decrypting, deletes the blob.
- Anything else is transient and deletes nothing.
- One promise chain covers every call.

`clear` is `removeItem`. If that fails, it also calls `deleteKey()`, a separate storage, so the leftover blob can no
longer be opened.

## 3. Sessions

`SessionRepository` is ported to core (`packages/core/src/ports/sessionRepository.ts`, exported from the index), with
tests from `SessionRepositoryTest`. It holds no session; `SessionHolder` does. It runs all its store calls on one
chain:

```ts
type PersistOutcome = "saved" | "notSaved" | "skipped";
class SessionRepository {
  constructor(store: SecretStore, server: MediaServer);
  /** Skipped when the session needs a cleartext acknowledgement, or when stillWanted() is false at write time. */
  save(session: Session, stillWanted: () => boolean): Promise<PersistOutcome>;
  /** Reads and resumes. Any write-back or clear it makes runs only if stillWanted() is true at that moment. */
  restore(stillWanted: () => boolean): Promise<RestoreOutcome>; // Restored | SignedOut | Rejected | Unavailable
  /** Unguarded, on the same chain. */
  clear(): Promise<SecretStoreResult<void>>;
}
```

The departures from the reference:

- no `AccountCache`, `verify` or `configured` address. `resume` checks the server ID (R1).
- **A session with an acknowledgement is not saved at all.** An `http` sign-in lives in memory only. The owner can
  change this.

The core comment at `mediaServer.ts:141` ("`SessionRepository.signOut`") becomes "`SessionRepository.clear`, called
by `SessionService.signOut`".

**Save.** After `holder.set` accepts the session, `SessionService` calls
`repo.save(session, () => holder.current() === session)`. No generation counter is needed: `holder.set` refuses a
second session, so after a sign-out, or a sign-out and a new sign-in, the old save finds a different holder value
and writes nothing. Sign-in reports `ok` whatever the outcome; the trace words are `saved`, `notsaved` and
`skipped`.

**Restore.** At App mount the screen starts in the existing `loading` state, so there is no sign-in flash and no
typing race. `service.restore()` takes an attempt number (`attempt = ++this.attempt`) and calls
`repo.restore(() => this.isCurrent(attempt))`. A `Restored` result goes through its own `holdRestored(session,
attempt)`, never through `store()`, which revokes stale attempts. If the attempt is not current, the session is
dropped without a revoke, because `resume` reused the stored token. Any other result shows the sign-in screen. The
wait is bounded by the client's probe timeout.

| Restore finds                                          | Result                              |
| ------------------------------------------------------ | ----------------------------------- |
| a transient store or selection failure                 | sign-in; blob kept                  |
| nothing; or unreadable or other-version JSON           | sign-in (unreadable: guarded clear) |
| a bad header or tag, or a missing or wrong key (store) | the store deletes it                |
| `SessionExpired` (401) or `ServerMismatch`             | guarded clear; sign-in              |
| offline, a timeout, anything else                      | sign-in; blob kept                  |
| ok, address upgraded                                   | guarded write-back; held            |

**Sign-out.** `signOut(): Promise<void>` never rejects:

1. `holder.clear()`, synchronously. It now returns the session it dropped.
2. `await repo.clear()`.
3. Revoke the dropped session's token, even if the clear failed.

Callers that do not wait are safe, because the promise never rejects; they write `void service.signOut()`.

**Accepted residual:** the clear, the `deleteKey` fallback and the revoke all fail. The next launch can then restore
that session. There is no marker, because it would need the same storage that just failed. The trace word is
`signout:incomplete`.

**`close()`** (unmount) drops the in-memory session without a clear or a revoke, and moves the attempt counter on.
Late sign-ins are still revoked.

**`reopen()`** only sets `closed = false`. The mount effect calls `restore()` on every mount. Under a Fast Refresh or
StrictMode double mount, the first restore is superseded and dropped, and the second one decides. That is safe,
because a superseded restore writes, clears, holds and revokes nothing.

**Back on the failed-load screen** (`App.tsx:397`, owner decision pending, Phil):

- After `SessionExpired`, it has already signed out.
- Otherwise the default is a new `service.dropSession()`: in memory only, and the blob is kept for the next launch.

Back from the live screen's "Sign out" (`App.tsx:375`) and from results (`:427`) still signs out.

An older blob put back by someone with the app's data (rollback or replay) is accepted as low risk: `resume` rejects
a revoked token.

## 4. Selection and fallback

The first call to the session store decides:

- the module is missing (`TurboModuleRegistry.get("StationBreakKeystore")` is null), or `available()` reports a
  different contract version → **packaging defect**: fallback, plus the debug trace `keystore:module-missing` written
  as `console.error`;
- `available()` returns `unavailable` → fallback;
- `available()` returns `ok` → keystore.

What gets cached:

- Only those three decisions are cached.
- A transient probe failure (`failed`) is not cached: that call returns failure, and the next call probes again.

`available()` probes only `getMostSecurePrivateKeystore`, the getter that `seal` and `open` use.

**`ACCEPT_SOFTWARE_KEYSTORE = false`** (a C++ constant, fail closed, owner decision pending, Phil). With it false, a
software (REE) keystore is `unavailable`. The level is traced as a fixed word.

**Fallback:**

- The session lives in memory; `load` never reads AsyncStorage.
- Only an explicit `save` (after a sign-in) or `clear` (after a sign-out) of the session key also calls `removeItem`
  on the old ciphertext. That needs no key, and it stops an older session coming back.
- A fallback decision, or a transient probe, never removes the ciphertext on its own.
- The device ID is in `DEVICE_STORE` and is never affected.
- Nothing is ever written in plain text.

## 5. The native module

**Source:** `native/keystore/`, from the SDK `idl-turbo-module` template, with the spike's IDL imports. The key alias
is a C++ constant. The key is AES-256-GCM, with encrypt and decrypt purposes and `exportable(false)`. The Promise
methods are:

- `available()` → `{contract, status, level}`
- `seal(plainB64, aadB64)` → `{ivB64, ctB64}`
- `open(ivB64, ctB64, aadB64)` → `plainB64`
- `deleteKey()`

**Contract, defined once:** `native/keystore/contract.json` holds the contract version, the method names and the
error codes. `scripts/gen-keystore-contract.js` generates `native/keystore/kepler/Contract.h` and
`app/src/secrets/keystoreContract.ts` from it, and both are committed. The TS spec
(`app/src/secrets/nativeKeystore.ts`) uses the non-enforcing `TurboModuleRegistry.get`.

**Error surface:** each JSI entry point is one `try { ... } catch (...)`, covering argument checks and base64 too. It
rejects with a fixed code only, never `what()` or a type name. The TS wrapper maps every rejection or thrown value to
the result type, and never rethrows, logs or traces it. Plaintext vectors are zeroed in C++. Hermes strings cannot be
zeroed, and that is accepted.

| Code          | Raised for                                                                                                                                  | Effect                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `unavailable` | `NotSupportedError`, `NoSuchKeystoreError` or `SecurityError` from the getter; a software keystore while it is not accepted                   | fallback                               |
| `keyMissing`  | `keystore::NoSuchKeyError` from `getKey`                                                                                                    | delete the key and the blob            |
| `keyInvalid`  | our C++ spec check fails: not an `ISymmetricKey`, not AES-256, or exportable (`matchesSpec`)                                                | delete the key and the blob            |
| `badTag`      | the type that `IDecryptionContext::decrypt` throws on a tag failure. **The IDL declares none**: the mapping stays empty until device check 3 | delete the blob                        |
| `failed`      | everything else (`DuplicateKeyError`, `KeyFormatError`, `InvalidArgumentError`, a `getRandom` failure, anything caught by `catch (...)`)       | transient: delete nothing; not cached  |

**Reaching the device build** (the BLOCK). A packed tarball with a `file:` dependency, as the spike proved; a `file:`
directory link fails in Metro.

- `scripts/pack-keystore.sh` (needs the Vega SDK) does the following:
  1. generates the contract;
  2. builds Debug and Release native for aarch64, armv7 and x86_64 with `vega build`;
  3. writes `SOURCE_SHA256`, a hash of `native/keystore/` and `contract.json`;
  4. runs `npm pack` to `app/vendor/stationbreak-keystore-<version>.tgz`.
- The tarball is **checked in**. CI has no SDK, so it cannot build one.
- `app/package.json` has `"@stationbreak/keystore": "file:vendor/stationbreak-keystore-<version>.tgz"`, so every
  build autolinks it, Debug and Release.
- The lock's integrity hash makes `npm ci` fail on any tarball swapped without a lock update.
- The step-by-step goes in `docs/native-keystore.md` (phase 2).

Why CI is unaffected:

- `npm ci` only unpacks the tarball; it needs no SDK.
- The app imports none of the package's JS, so Jest and typecheck don't depend on it.
- App tests mock `@amazon-devices/keplerscript-turbomodule-api`, as `choicesStore.*.test.ts` already does.

**Tripwires:**

- **Stale tarball:** an app Jest test (it runs in CI) compares the installed package's `SOURCE_SHA256` with a hash of
  the committed `native/keystore/` and `contract.json`. Native source changed without a repack → CI fails.
- **Missing module at runtime:** `keystore:module-missing` (§4).
- **On a device:** check 10 (§7).

**Residual:** the binary is built on a maintainer workstation. The hash proves the source is fresh, not where the
binary came from. The tarball's size is reported in phase 2.

## 6. Tests and the files that change

### Core

- `sessionRepository.test.ts` (ported), plus:
  - the guard is false at write time → no save, write-back or clear;
  - an acknowledged session → `skipped`;
  - `clear` runs on the same chain, after a queued save.

### `app/src/secrets/`

- `blobCodec.test.ts`: every `BlobCodecTest` case.
- Store:
  - the round trip;
  - a missing key on save deletes the leftover first;
  - a load with no blob makes no key call;
  - a corrupt header → blob deleted;
  - a wrong AAD or a moved blob with `badTag` → blob deleted;
  - `keyMissing` or `keyInvalid` → key and blob deleted;
  - `failed` on each method deletes nothing;
  - a seal or the RNG refused → nothing written;
  - a failed `removeItem` → `deleteKey` is called;
  - calls stay in order;
  - no call throws;
  - nothing stored contains the token, its base64 or its UTF-8 bytes.
- **Error leak:** the fake module throws an `Error` whose message holds a synthetic token, and the text reaches no
  result, trace, console call or storage call.
- Selection:
  - concurrent first calls decide once;
  - a missing module or a contract mismatch → the `console.error` trace;
  - `failed` is not cached;
  - `unavailable` is cached;
  - a software level with the flag false → fallback;
  - the fallback never reads the blob;
  - it removes the blob only on an explicit save or clear;
  - a launch that is only transiently unavailable removes nothing;
  - the device ID is untouched by every fallback path.
- Contract:
  - the generated `Contract.h` and `keystoreContract.ts` match the generator's output;
  - the TS spec's methods equal the method names registered in the C++ (parsed from the source) and in
    `contract.json`;
  - `SOURCE_SHA256` matches.

### `sessionService.test.ts`

- **Save versus sign-out:** a save has started, sign-out runs before it reaches the store, and no blob is left.
- **Sign-out, then an immediate new sign-in:** the old clear lands before the new save, and only the new session is
  stored.
- **Sign-out order:** the holder is cleared synchronously, then the store clear, then the revoke of the returned
  token; the revoke still runs if the clear fails.
- **Clear and revoke both fail:** the trace says `signout:incomplete`, and no retry is implied.
- **A superseded restore**, overtaken by a sign-in, by demo data, or by `close`, **including after `resume` has
  returned but before `holdRestored`:** it writes, clears, holds and revokes nothing. It is tested for the write-back,
  the unreadable clear, and the expiry and mismatch clears. The test fails if the path goes through `store()` (a
  revoke spy).
- **Restore under `close()` then `reopen()`:** only the second restore holds.
- `close` neither clears nor revokes.
- An offline restore keeps the blob.
- `dropSession` keeps the blob.

### App

- The App shows `loading` while a restore is pending, then sign-in, or the load.

### Files that change (logic only; no styling files)

- **`packages/core/src/ports/sessionRepository.ts`** (new), its export from `index.ts`, and the comment at
  `mediaServer.ts:141`.
- **`app/src/session/sessionService.ts`:**
  - `restore`, `holdRestored`, `dropSession`;
  - `signOut` becomes async;
  - persistence;
  - a third constructor parameter, `repository`, defaulting to one over `InMemorySecretStore`. That default keeps the
    11 test constructions unchanged: `attempts.test.ts` ×4, `client.test.ts` ×3, `debugSignIn.test.ts`,
    `sessionHolder.test.ts`, `sessionService.test.ts`, `noStorage.test.ts`.
- **`sessionHolder.ts`:** `clear()` returns the dropped session.
- **`watchSessions.ts`:** `void service.signOut()`.
- **`app/src/session/client.ts`:** the device ID over `DEVICE_STORE`.
- **`App.tsx`:**
  - the initial `loading` state;
  - restore at mount;
  - `void` on its 3 `service.signOut()` calls;
  - `dropSession` on the failed-load Back.

  `LiveScreen.tsx`, `liveReporting.ts`, `serverPlayback.ts`, `guideNav.ts` and `Guide.tsx` take sign-out only as a
  callback or an action name, so they do not change.
- **`channels/choicesStore.ts`:** imports the moved device store. `choicesStore.missing.test.ts` and
  `choicesStore.present.test.ts` change their mock paths only.
- **`noStorage.test.ts`:**
  - the allowlist becomes `app/src/storage/deviceStore.ts` alone, the only file that names AsyncStorage;
  - `secrets/` reaches it only through the injected `kv`;
  - the scan of `session/`, `signin/` and `data/` stays;
  - the end-to-end check asserts no plaintext token is written.
- **`app/package.json` and its lock:** the `file:` tarball dependency.
- **New:** `native/keystore/`, `scripts/pack-keystore.sh`, `scripts/gen-keystore-contract.js`,
  `docs/native-keystore.md`.
- **Comments:** `liveBack.ts`, `docs/known-limitations.md`.

## 7. Device-only checks for #60 (wait for Phil's go)

1. `available()` on a stick, and the level (`tee` or `software`).
2. Seal then open round-trips a synthetic blob.
3. A flipped ciphertext byte and a changed AAD are refused, and **which exception type** `decrypt` throws (this fills
   in `badTag`).
4. The session restores across an app restart and a device reboot.
5. After a reinstall: no key, or a restore that fails closed and clears.
6. Sign-out, then a restart → sign-in, and no blob.
7. A token revoked on the test server → cleared at the next launch.
8. The test server offline at launch → sign-in, and the blob survives.
9. The seal and open time on the floor stick.
10. **A Release vpkg** has the module linked, with no `keystore:module-missing` in a debug build of the same commit,
    and `available()` reaches native code.

Synthetic or throwaway test-server data only. No token, URL or address is logged.
