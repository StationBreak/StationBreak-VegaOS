# Design: the session token in secure storage (issue #60)

Owner decision (2026-11-12, #60): option 1. A small native turbo module over the OS keystore seals the session; the
ciphertext lives in AsyncStorage. No plaintext token at rest, ever. Spike: `docs/spikes/vega-keystore.md` (PR #61).
Revised after crew:security (CONCERN ×2) and crew:architecture (BLOCK, then CONCERN). Both PRs are labelled
**unverified on device**.

Reference (pinned `ea9c698`, read only, `git -C ../stationbreaktv show ea9c698:<path>`):

- `data/settings/src/main/kotlin/tv/stationbreak/data/settings/keystore/BlobCodec.kt`
- `data/settings/src/main/kotlin/tv/stationbreak/data/settings/keystore/KeystoreSecretStore.kt`
- `data/settings/src/test/kotlin/tv/stationbreak/data/settings/keystore/BlobCodecTest.kt`
- `core/domain/src/main/kotlin/tv/stationbreak/core/domain/SessionRepository.kt`
- `core/domain/src/main/kotlin/tv/stationbreak/core/domain/SecretStore.kt`

Native API: SDK 2.0.13986, `KeplerCryptoInterface` `keystore.idl` and `crypto.idl`.

## 0. Two PRs

**PR A: pure TypeScript, CI-tested, coded first.**

- core `SessionRepository` and `storedSessionCodec`, plus the keyless `DeviceIdStore` port;
- `JellyfinMediaServer.forget(session)` (over `ApiClient.forget`);
- the `SessionService` changes and guards;
- the device-store move and device-ID persistence;
- the App restore flow;
- the composition root;
- the session store factory, the TS `KeystoreSessionStore`, `BlobCodec`, the native wrapper and the TS contract file,
  all tested against a fake module;
- all their tests.

In production the module is absent, so the factory picks the fallback. That is today's behaviour: a restart signs out.

**PR B: native.**

- `native/keystore/` (C++);
- the C++ side of the contract test;
- the pack script and the tarball;
- the packaging tripwires;
- `docs/native-keystore.md`;
- `native/` added to the root `.eslintrc` `ignorePatterns` and to `.prettierignore`.

## 1. Stores

- **The port** is `packages/core/src/ports/secretStore.ts`, the reference `SecretStore`, already in core. It is
  unchanged.
- **The plain device store** is `deviceStore()`, `DEVICE_STORE`, `KeyValueStore` and the lazy, guarded AsyncStorage
  load (#120, #121). They move from `channels/choicesStore.ts` to `app/src/storage/deviceStore.ts`. There is no
  re-export shim: `choicesStore.ts`, `tracks/deviceTrackChoiceStore.ts`, `channels/choicesStore.test.ts` and
  `tracks/deviceTrackChoiceStore.test.ts` import from the new path, and the `choicesStore.missing` and `.present`
  tests update their mock paths.
- **The device ID** goes in `DEVICE_STORE` in plain text. It is not a secret; it names the device (ADR-0006).
  `StoredDeviceIdProvider` (core) takes a narrower, keyless port, `DeviceIdStore`, with `loadDeviceId()` and
  `saveDeviceId(id)`, declared in `ports/deviceId.ts`. Its method names differ, so a `SecretStore` never satisfies it.
  The core tests pass an in-memory `DeviceIdStore`. The app passes `deviceIdStore(DEVICE_STORE)`, which reads and
  writes one key only, `stationbreak.device_id` (the plain device store holds other keys too: see "Keys in the device store" below). The ID comes from `crypto.getRandomValues` where the runtime has it.
  Otherwise it is `Math.random`, as `randomUuid` already does; whether Hermes on a stick has it is device check 11. The
  sealed store holds one key, `session`, and nothing else is sealed. The device ID never waits on the
  keystore, and a keystore fault never loses it. `memoryDeviceIds()` stops being the default of
  `createMediaServer`, whose `deviceIds` parameter becomes required.
- **The session store** comes from `createSessionStore(nativeOrNull, kv)` in `app/src/keystore/index.ts`, one
  factory. Its first call decides between keystore and fallback (§4).
- **Composition root:** `app/src/composition.ts` `createAppServices()` is the one place that wires `DEVICE_STORE`,
  the device ID provider, `createMediaServer(transport, deviceIds)`, the session store, `SessionRepository`,
  `SessionHolder` and `SessionService`. `App.tsx` calls it once, from `useMemo`. A test checks that the production
  wiring uses neither `InMemorySecretStore` nor `memoryDeviceIds`.

## 2. Blob format (`BlobCodec.kt`, unchanged) and store rules (`KeystoreSecretStore.kt`)

- **Blob:** `[1][12][iv][ciphertext + 16-byte tag]`. Decode refuses a wrong version, a wrong IV length, or fewer than
  30 bytes.
- **AAD:** `[1][12]` + UTF-8 of `"session"`.
- **Storage key:** `stationbreak.secret.` + the lowercase hex SHA-256 of `"session"`, a constant tested against
  Node's `crypto`. Any other key fails. The value is base64.
- **Where:** `app/src/keystore/blobCodec.ts`, with every `BlobCodecTest` case ported.
- **The IV** comes only from native code: a fresh random 96-bit IV for every seal, from `ICrypto.getRandom(12)`, never
  reused or derived (PR B). If it fails, the seal fails and nothing is
  written.

The rules:

- `save` on a missing key deletes the old blob, then creates the key.
- A key that is not ours is a key fault.
- `load` with no blob returns none and never touches the key.
- A key fault deletes the key and the blob.
- A blob fault, only while decrypting, deletes the blob.
- Anything else is transient and deletes nothing.
- `clear` is `removeItem`. If that fails, it also calls `deleteKey()`, so the leftover blob can't be opened.

**One serialisation chain.** The store has no chain of its own. Its only caller is `SessionRepository`, which runs
store calls one at a time. The composition root gives the store to nothing else.

**Timeouts.** The TS wrapper races every native call against `NATIVE_TIMEOUT_MS`. Device check 9 sets the value; a
placeholder is used until then. A timeout is `failed`. A late result is ignored.

## 3. Sessions

`SessionRepository` is ported to core (`packages/core/src/ports/sessionRepository.ts`, exported from the index), with
tests from `SessionRepositoryTest`. It holds no session; `SessionHolder` does.

```ts
type PersistOutcome = "saved" | "notSaved" | "skipped";
interface SaveResult {
  outcome: PersistOutcome;
  /** The stored session this save may have replaced (another token), after any attempt to write; else null. */
  previous: StoredSession | null;
  /** True when the stored session was to be removed and the removal failed: the older blob may come back. */
  removalFailed: boolean;
}
interface ClearResult {
  previous: StoredSession | null;
  /** False when the store could not remove it. */
  cleared: boolean;
}
class SessionRepository {
  constructor(store: SecretStore, server: Pick<MediaServer, "resume">);
  /**
   * Skipped when the session has an acknowledgement, when checkCleartext(address, null) !== null, or when stillWanted()
   * is false at write time. A session that may not be stored (skipped) still removes the stored one. When the write
   * fails, a stored session of another token is removed too (best effort) so it cannot come back, and is returned as
   * `previous`; one with this token is left, it is this session. When the store cannot be read and nothing is known,
   * the unknown blob is removed as well.
   */
  save(session: Session, stillWanted: () => boolean): Promise<SaveResult>;
  /** The load runs on the chain, `resume` runs off it, then the guarded write-back or clear goes back on it. */
  restore(stillWanted: () => boolean): Promise<RestoreOutcome>; // Restored | SignedOut | Rejected | Unavailable
  /** Unguarded, on the chain. Returns the stored session it removed: read, or else the last one read or written. */
  clear(): Promise<ClearResult>;
}
```

**One codec:** `packages/core/src/model/storedSessionCodec.ts`, `encodeStoredSession` and `decodeStoredSession`,
version 1. The JSON fields are `version`, `userId`, `token`, `serverId` and `address` (`encodeStoredAddress`).

- `encodeStoredSession` is the single place in core or app allowed to call `token.reveal()` for sealing. A test scans
  `packages/core/src` and `app/src` for `.reveal()` outside it and the Jellyfin request code.
- `decodeStoredSession` rebuilds the session through `decodeStoredAddress` and `checkServerAddress`, plus the
  `userId`, `serverId` and `AccessToken` constructors, which refuse anything they would refuse from a server. It also
  refuses any other version.
- An authenticated payload that fails to decode is a **blob fault**: the repository clears it.
- `JSON.stringify` is never applied to a `Session` or a `StoredSession`; their `toJSON` redacts.

**Revoking what is replaced.** The repository reads the previous stored session, on the chain, before every `save`
and `clear`. `SessionService` revokes a returned `previous` as `revokeStored(stored)`: `server.resume(stored)`, then
`server.revoke(session)`, without waiting. If `resume` fails (expired, offline), there is nothing more it can do,
which is the accepted residual. This covers:

- a sign-out during a restore, where the clear returns the blob's session;
- a different user signing in over a blob kept from a timed-out or offline restore.

The same user on the same device is replaced by Jellyfin itself (ADR-0006), and the `previous` token check skips the
revoke when the token is the same.

The chain is held only across store calls, never across the `resume` network call.

The departures from the reference:

- no `AccountCache`, `verify` or `configured` address. `resume` checks the server ID (R1);
- a session with an acknowledgement is not saved (an `http` sign-in lives in memory only; the owner can change this).
  A wanted sign-in that may not be stored still replaces the stored session: the old blob is removed and its token
  revoked. **Note for the owner (Phil, to confirm):** `http` to an address that needs no cleartext yes (a private LAN
  address) IS sealed and stored, like `https`.

The core comment at `mediaServer.ts:141` becomes "`SessionRepository.clear`, called by `SessionService.signOut`".

**`resume` mints no token.** `packages/jellyfin/src/authenticator.ts`, `resume`:

- It probes `stored.address`, and refuses `ServerMismatch` on a different server ID or binding.
- It builds a session from **`stored.token`**, `remember`s it, and calls `GET Users/Me` with it.
- It refuses `ServerMismatch` on a different user, and otherwise returns a session with the same `stored.token`.
- It forgets the binding it made on any answer that does not confirm the user (a refusal, a server error, an
  unreadable answer, a timeout, a different user). The client binds by token, so a superseded duplicate resume that
  fails this way also unbinds a live session with the same token. Accepted: the live session's next token call probes
  the server again (one extra check) and then works. Unlike the app's `forgetUnheld`, this forget is not guarded;
  `authenticator.test.ts` pins it.

So a restore superseded by anything other than sign-out drops its session without a revoke: the blob still holds the
token for the next launch. A sign-out supersede is covered by the clear returning `previous`. A dropped restore calls
`server.forget(session)`, a new `JellyfinMediaServer` method over `ApiClient.forget`, so its binding does not outlive
it. If a transport
cannot carry a token call, `tokenCallAllowed` is false, so `resume` returns `TransportUnsafe`, which is not fatal: the blob
is kept. (Release builds now carry token calls; see #46 in `docs/known-limitations.md`.)

### `SessionService`

- **`repository` is a required constructor parameter.** A test helper, `inMemoryRepo()`
  (`app/src/session/testing.ts`), serves the 11 test constructions: `attempts.test.ts` ×4, `client.test.ts` ×3,
  `debugSignIn.test.ts`, `sessionHolder.test.ts`, `sessionService.test.ts` and `noStorage.test.ts`.
- **Exactly one `holder.set`**, in a private `hold(session, attempt, onStale)`, used by both sign-in and restore.
- **Save.** After `holder.set`, call `repo.save(session, () => holder.current() === session)`. A `saved` result is
  recorded as `savedSession = session` only while that is still the held session. The trace words are `saved`,
  `notsaved` and `skipped`. A returned `previous` is revoked with `revokeStored`.
- **Restore.**
  1. `attempt = ++this.attempt`.
  2. Run `repo.restore(() => this.isCurrent(attempt))` under an overall deadline, `RESTORE_DEADLINE_MS`. When it
     passes, the attempt is moved on and the result is `Unavailable`.
  3. A `Restored` result goes through `hold(session, attempt, forgetOnly)`, never the sign-in path that revokes. If
     the attempt is not current, or `holder.set` throws `SessionAlreadyHeld`, the session is dropped with
     `server.forget` and no revoke. If it is held, it is marked `savedSession`, because it came from storage.
- **Sign-out.** `signOut(): Promise<void>` never rejects:
  1. `attempt++`, which supersedes an in-flight restore.
  2. `dropped = holder.clear()`, synchronously.
  3. `savedSession = null`.
  4. `await Promise.allSettled([repo.clear().then(revokePreviousIfOther), dropped && server.revoke(dropped)])`
     (`cleared: false` feeds the `signout:incomplete` trace). The
     revoke of the held session does not wait for the clear. When the clear returns a stored session with another
     token (a restore in flight, or a kept blob), it is revoked too.

  If all of the clear, `deleteKey` and the revoke fail, that is an accepted residual (trace `signout:incomplete`): the
  next launch may restore that session. A marker would need the same failed storage. Likewise, when a sign-in replaces
  a stored session of another token but cannot remove its blob, the trace says `replace:incomplete`; that session is
  revoked if its server can be reached; otherwise the next launch may restore it (accepted residual).

- **`close()`** (unmount) drops the in-memory session and moves the attempt on. It revokes
  only an **unsaved** session; a saved one stays for the next launch. If its save is still pending, the decision
  waits for that save's outcome. The guard turns false at the drop, so either the blob was already written (no
  revoke), or the save is skipped (revoke). Late sign-ins are still revoked.
- **`reopen()`** only sets `closed = false`. Each mount restores, and under a double mount the first restore is
  superseded and dropped.

**Rewritten `attempts.test.ts` cases.**

- "revokes and drops a session that is already held, once" becomes:
  - "close revokes an unsaved held session, once";
  - "close keeps a saved session (no revoke, blob kept)";
  - "close during a pending save revokes only if the save was skipped".
- "revokes a password sign-in that answers after the app went away", "holds nothing from a sign-in begun after it",
  "after reopen takes sign-ins again" and "reopen does not revive an attempt that began before the close" keep their
  meaning; only the constructor changes.

### App (`App.tsx`, logic only)

- **Startup.** The first screen is `{kind: "loading", progress: null, label: "Signing in..."}`. The existing loading
  view shows the label text in place of its default; no style changes.
- **When the restore ends:**
  - `Restored` → `holder.set` → `watchSessions` → load, as now.
  - Otherwise → `setScreen({kind: "signin"})`, but only if `mounted.current` and this restore is still the current
    one (`restoreId`).
- **A failed restore, offline or timed out included** (no user action), shows the normal sign-in screen with no
  reason line, which keeps `SignInScreen.tsx` out of PR A. The blob is kept and the next launch retries. Owner
  decision pending (Phil).
- **Back on the failed-load screen** (`App.tsx:397`, a user action that lands on sign-in) signs out as it does today:
  the blob is cleared and the token revoked. Owner decision pending (Phil). `leave.ts` is unchanged, and there is no
  `dropSession`.

Rollback or replay of an older blob is accepted as low risk: `resume` rejects a revoked token.

## 4. Selection and fallback

The first call decides:

- the module is missing, or `available()` reports another contract version → fallback, plus the debug trace
  `keystore:module-missing` written as `console.error` (in PR A, production always takes this branch);
- `unavailable` → fallback. The debug trace names the reason: `no-keystore`, or `software-refused`;
- `ok` → keystore.

What gets cached:

- Only those decisions are cached.
- A `failed` or timed-out probe is not cached: that call fails, and the next call probes again.

`available()` probes only `getMostSecurePrivateKeystore`.

**`ACCEPT_SOFTWARE_KEYSTORE = false`** (fail closed, owner decision pending, Phil), enforced in both C++ and TS: the
app takes the keystore only when `available()` says `ok` at level `tee`; an unknown level is traced `unknown-level`. On a stick with only a software
keystore, **the feature is inert**: sessions stay in memory, as today, and the trace says `software-refused`.

**Fallback** (the store that keeps nothing; since §4b it is used only when the crypto-file backend cannot load either):

- `load` always returns none and never reads AsyncStorage. `save` keeps no copy: the session lives only in
  `SessionHolder`, as today (the `sessionHolder.ts` comment is updated to say so).
- Only an explicit `save` (after a sign-in) or `clear` (after a sign-out) of the session key also calls `removeItem`
  on the old ciphertext. That needs no key, and it stops an older session coming back.
- A fallback decision, or a transient probe, never removes it on its own.
- **Accepted residual:** any save or clear whose read failed and that has nothing known from this launch cannot revoke
  the older session: a sign-in or sign-out on a fallback launch (it removes an older blob it cannot open), a save after
  a probe that failed, and the not-storable and not-written branches of `save` in the same state. That token stays
  valid until revoked on the server (Jellyfin tokens do not expire by default).
- **Accepted residual:** the store cannot be read and removing the unknown blob also fails. Nothing is revoked (the
  session in it is unknown), the blob stays, and the next launch may restore it. The trace says `replace:incomplete`.
- The device ID is unaffected; it lives in `DEVICE_STORE`.
- Nothing is ever written in plain text.

## 4b. The second backend: keplercrypto and the file system (Phil's go, after the native keystore failed on the stick)

The private keystore failed on the Fire TV stick with `NotSupportedError` (Vega OS 2.0), so the native keystore cannot be
the only backend. The order is now: **the native keystore first; when it is absent or unavailable (no module, or
`available()` says `unavailable` or rejects with `unavailable`: what the stick does), the crypto-file backend; when that
cannot load either, the store that keeps nothing (§4).** Phil accepted this backend's threat model for a keystore that cannot
be used, **not** for one that is present and refused: **another contract version, a software level (while
`ACCEPT_SOFTWARE_KEYSTORE` is false) or an unknown level keep the session in memory only**, as before. The keystore is
probed first on every launch, and nothing about the probe is cached (it is one cheap call; a cache could go stale).

**A probe that times out or fails with an error that is not `unavailable` decides nothing.** That call fails, the next call
probes again, and no backend is chosen meanwhile, so a module that hangs (or errors) **stalls the restore and persists
nothing**: fail closed, as designed. The crypto-file backend is not tried instead, because "the keystore did not answer" is
not "the keystore cannot be used". (The ports of the crypto-file backend are looked for only when a decision needs them, at
most once; a probe that fails never loads keplercrypto.)

**OWNER DECISION NEEDED (not accepted): the policy trade-off.** A keystore that is _unavailable_ now gets this backend, whose
key sits beside the blob; a keystore that is present but _refused_ (a software level while `ACCEPT_SOFTWARE_KEYSTORE` is
false, an unknown level, another contract version) keeps the session in memory only, which is stricter. A stick whose keystore
is software-only therefore stores nothing, while a stick with none stores a session with its key beside it. Routing the
refused cases to this backend as well would be simpler (it would remove the leftovers handling in `FallbackSessionStore`) and
store more sessions, at the cost of accepting the weaker threat model for a keystore that does exist. Which way is the
owner's call; the code follows what Phil accepted (unavailable only).

**OPEN: a smaller migration design.** When a later launch uses another store than the one that kept the session, this
document's leftovers rule (read before delete, revoke an orphan) covers it. A smaller design was considered after the
reviews and **not built here**: hand the leftover to the repository as the session, move it into the new store, delete it,
with no orphan path at all, and let a save that finds an unreadable leftover fail. It would drop `onOrphan`, `retireBeside`
and the held-session check, at the price that a save can then fail where it succeeds today. It is open, filed as a follow-up,
not rejected.

**A later launch that does not use this backend** (the earlier one kept its session here): the store that launch uses takes
over the leftover so it is not stranded. The rule (`keystore/leftovers.ts`): a leftover is deleted only after a read of it has
succeeded in this process, and a session in it that was **not handed back** to the app is **revoked on the server** (the
attempt is **started before** the record is deleted and is **not awaited**: a launch restore waits on the repository's one
chain, and a slow server must not hold it; the outcome does not matter to the deletion; never logged). A session equal to the
one this process holds (it loaded or saved it) is live and is **never** revoked here. A session that
was handed back is revoked by the repository as the previous session (it restores it, or revokes it when a new sign-in
replaces it). A record that cannot be read is neither revoked nor deleted: it stays for the next launch. The repository runs
every store call on one chain, so these calls never interleave.

- _The keystore's store_ (`NativeStore`): `load` reads the leftover whatever the keystore answered. If the keystore had
  nothing, a leftover session is handed back, moved into the keystore, and deleted. If the keystore's own load **failed**
  (a timeout, say), the leftover is still handed back (not moved: the keystore's state is unknown), so a later save deletes it
  after the repository has revoked it. If the keystore **holds a different session** (reachable: the leftover was unreadable,
  the user signed in, the next launch reads both) the leftover is revoked through `onOrphan` and deleted; the same session
  (a move that left its copy) is just deleted. `save` and `clear` delete a leftover this process has read; one it has not read
  is **read first** (nothing: deleted; a session: revoked, then deleted; unreadable: left, and a `clear` is then a **failed
  clear**, which the app reports as `signout:incomplete`; a sign-out still revokes the held session and drops it from memory).
- _The store that keeps nothing_ (`FallbackSessionStore`, a keystore that is present but refused: another contract, a software
  or unknown level): `load` hands the session back and does **not** delete it (a TV app killed before the repository has revoked
  it leaves it for the next launch); the `save` or `clear` that follows deletes it, with the same read-first rule. So
  launch 1 unavailable, launch 2 refused, a sign-out there, launch 3 unavailable again does **not** bring the session back.
- `onOrphan` is wired in the composition root to `revokeStoredSession` (`app/src/session/revokeStored.ts`), the one copy that
  `SessionService.revokeStored` also uses: confirm the stored session with the server (`resume`: the same gates as a restore),
  then `revoke` it. A session whose server cannot be reached stays valid there until it is revoked another way.
- A leftover that is damaged is deleted by its own store; one that cannot be read decides nothing.

**What it is** (`app/src/keystore/cryptoFileStore.ts`; Amazon's documented approach, forum t/29745): AES-256-GCM through
`@amazon-devices/keplercrypto`, the key and the sealed blob kept in the app's `/data` folder through
`@amazon-devices/kepler-file-system`. Both are new app dependencies (`app/package.json`; an `overrides` entry keeps the
package `react-native-tscodegen-types` from pulling a nested React Native 0.60 tree into the lockfile).

- **Key:** `new Crypto().makeSymmetricKeyBuilder()` with `bits = 256`, `buildGenerated()`, `exportRaw()`. A **fresh key per
  save**, so no key ever seals twice.
- **Nonce:** 12 bytes from `new Crypto().getRandom(12)`, the **instance method** (it returns `Promise<number[]>`; the module
  has no `getRandom` export, which is what our Nov 22 check looked for: that statement in the PIN note is corrected). Never
  `Math.random`. Each byte is checked (an integer 0..255), the length is checked, and a nonce this process has already used
  is refused (a broken source that repeats itself seals nothing). If `getRandom` is missing, throws, rejects or gives the
  wrong thing, **nothing is sealed** and the call fails (`SECRET_STORE_FAILURE`, so the session stays in memory):
  **`getRandom` is a hard dependency for persistence**; without it this backend keeps nothing.
- **Seal:** the GCM builder with the key, the nonce as `iv`, the key name and header bytes as `additionalData` (the same AAD
  as the native store, `blobCodec.ts`), a 128-bit tag. The blob is the same `[version][ivLength][iv][ciphertext + tag]`.
  The output must be **exactly the plaintext's length plus 16** (a missing tag, say, stores nothing), and after the write the
  record is read back, compared **and opened once**: only a record that gives the plaintext back replaces the old one.
- **What wipes a record:** only a record that does not parse, whose `decrypt` call rejects with the platform's own
  `SecurityError` (mapped to `AuthenticationFailed` by `keplerCryptoPorts.ts`), or whose authenticated value is not UTF-8 (that
  slot only). Any other fault (a key that will not import, a builder, an internal turbo-module error) proves nothing: the call
  fails, nothing is wiped.
- **Record:** one small JSON text per slot, exactly `{v, n, k, b}`: format version, sequence number, the key (base64) and
  the blob (base64). Strictly parsed: any other shape is corrupt.
- **Files:** `/data/stationbreak.secret.<hash>.a` and `.b`. The File System API has **no rename**, so "write a temp file and
  rename it" is not available. The equivalent is two slots: a save writes the slot that does _not_ hold the current record,
  **reads it back and compares**, and only then removes the old one, so a whole record exists at every moment; a load takes
  the whole record with the higher sequence number. A slot that does not parse or does not authenticate (a torn write, a
  flipped byte, a wrong key name) is **wiped**; with no whole record left the result is signed out. A slot the platform cannot
  _read_ decides nothing (nothing is wiped, the call fails). Clearing removes both slots (the key goes with them); a file that
  will not go is overwritten with nothing a record can be read from, then removed, and if even that fails the clear fails.
- **Also:** when this backend holds the session, an explicit save or clear removes the blob an earlier launch's native
  keystore may have left in the key-value store (it needs no key), so an older session cannot come back; a `clear` whose
  removal of it fails is a failed clear.
- **Unchanged and tested with it:** an http session (one that needs the cleartext yes) is **never stored** (core's
  `SessionRepository`); a sign-out **revokes the token on the server best effort** and **always** wipes the key and the
  blobs, whether or not the revoke succeeds or even answers (`SessionService.signOut`).
- Nothing is logged. The trace names only the fixed words `keystore:backend crypto-file`.

**Threat model, honestly.** The key lives next to the blob in the same app-private folder. This is **obfuscation against
casual reads, not a hardware-backed store**.

- _Protects against:_ the token appearing in plain text in a copied file, a backup, a support bundle or a log; another app
  (the folder is not shared between apps); a torn or damaged file being trusted (the tag fails and the record is wiped);
  a stale record coming back (the sequence and the explicit wipe).
- _Does not protect against:_ anyone who can read the app's `/data` folder reads both the key and the blob and can open the
  token (a rooted device, a physical dump, a debugger on a debuggable build). It adds nothing against an attacker with
  that access. There is no hardware root, no non-exportable key and no per-boot secret.
- _Not protected:_ replay of an older record (accepted, as in §3: `resume` rejects a revoked token); the sequence number is
  not authenticated (the key and blob sit together, so an attacker who can write the folder can write a record).
- _The token itself_ is a Jellyfin access token: it can be revoked on the server, which is what a sign-out does.
- **Known gaps** (a session deleted without a revoke): (1) when this backend holds the session, a save or clear **deletes the
  legacy keystore blob** an earlier launch left in the key-value store **without reading or revoking it** (it needs the
  keystore's key; the store that keeps nothing always did the same); (4) a record damaged beyond parsing or authentication is
  deleted with its session unknown. Two more are **owner decisions NEEDED, not accepted**: (2) a leftover whose revoke attempt
  failed or never ran (the server was away) is still deleted, so that session stays valid on the server until it expires or an
  administrator removes it; (3) a leftover that can never be read (a file the file system will not return) is never deleted
  or revoked, and every sign-out then reports incomplete for good. No escape for either is built. A token is
  admin-revocable on the server in every case.
- _Residuals:_ `writeStringToFile` is not documented to truncate an existing file, so a slot is removed before it is
  written; a platform that reports a remove it did not do would leave an old record (the load takes the higher sequence).

**Device checks for this backend** are in one place, `docs/spikes/vega-device-checks.md` (the crypto-file session store):
what the stick does for `getRandom`, key generation, the GCM builder (the tag convention is assumed, and a wrong assumption
fails closed at the first save), the file system calls, a restart and a sideloaded update, a sign-out, an http address, and the
time of `available()`, a save and a load.

## 5. The native module (PR B; its TS side is in PR A)

The module is built from the SDK `idl-turbo-module` template, with the spike's IDL imports. The key alias is a C++
constant. The key is AES-256-GCM, with encrypt and decrypt purposes and `exportable(false)`. The Promise methods are:

- `available()` → `{contract, status, level}`
- `seal(plainB64, aadB64)`
- `open(ivB64, ctB64, aadB64)`
- `deleteKey()`

**Software keystores:** `ACCEPT_SOFTWARE_KEYSTORE` is enforced in C++ on **every** getter call: in `available()`,
`seal`, `open` and `deleteKey`, not only at selection. If `seal` returns `unavailable` mid-session (the keystore went
away, or the level changed), the save is `notSaved`, the session stays in memory, and nothing is written. The blob is
untouched unless it holds another token: then it is removed (best effort) and that session revoked, as for any write
that fails over another session. Selection is not redone in that run.

**Concurrency:** a C++ `std::mutex` serialises every entry point. In TS, the raced native promise gets a `.catch`, so a
late rejection after a timeout is never unhandled. A late `seal` result after a timeout never reaches
`kv.setItem`.

**Contract:** one TS constants file, `app/src/keystore/keystoreContract.ts`, holds the contract version, the method
names and the error codes. A PR B test greps `native/keystore/kepler/*.cpp|h` for the same version, method
registrations and code strings. There is no generator.

**Error surface:** each JSI entry point is one `try { ... } catch (...)`, covering argument checks and base64 too. It
rejects with a fixed code only. The TS wrapper maps every rejection, thrown value or timeout to the result type, and
never rethrows, logs or traces it. Plaintext vectors are zeroed in C++. Hermes strings cannot be zeroed, and that is
accepted. So are the copies the C++ cannot reach: those in the APMF marshalling and IPC buffers, and in `std::string`
copies the runtime makes (small-string storage included).

| Code          | Raised for                                                                                                  | Effect                      |
| ------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------- |
| `unavailable` | `NotSupportedError`, `NoSuchKeystoreError` or `SecurityError` from the getter; a refused software level     | fallback                    |
| `keyMissing`  | `keystore::NoSuchKeyError` from `getKey`                                                                    | delete the key and the blob |
| `keyInvalid`  | our C++ spec check (not an `ISymmetricKey`, not AES-256, exportable)                                        | delete the key and the blob |
| `badTag`      | the type that `decrypt` throws on a tag failure. The IDL declares none, so it is empty until device check 3 | delete the blob             |
| `failed`      | everything else, and a timeout                                                                              | delete nothing; not cached  |

**Packaging** (recorded now, built in PR B):

- `scripts/pack-keystore.sh` (needs the SDK) builds Debug and Release native for aarch64, armv7 and x86_64.
- It writes the stable file `app/vendor/stationbreak-keystore.tgz`, which is **checked in**, because CI has no SDK.
  `app/package.json` takes it as `file:vendor/stationbreak-keystore.tgz`, and every build autolinks it.
- **The manifest inside it (`BUILD.json`):**
  - the SDK version;
  - a builder label, generic and never a person's name;
  - the contract version;
  - `sourceSha256`: SHA-256 over the sorted `git ls-files native/keystore app/src/keystore/keystoreContract.ts`, each
    as `path\0` plus its content with LF line endings.
- **CI checks with no SDK** (an app Jest test that reads the tarball and `node_modules/@stationbreak/keystore`):
  - `sourceSha256` equals the hash of the committed files;
  - the tarball lists `libStationBreakKeystore.so` for each of the three arches;
  - the lock entry has `integrity`;
  - `package.json` and the lock name the same file;
  - the tarball's `package.json` has no `preinstall`, `install`, `postinstall` or `prepare` script;
  - the tarball is at most **3 MB**.
- **`npm ci`** only unpacks the tarball. The app imports none of its JS, so Jest and typecheck don't depend on it.
- **Supply chain:**
  - `app/vendor/stationbreak-keystore.sha256` is committed. It lists the SHA-256 of the tarball and of each `.so`
    inside it.
  - CI checks that the lock's `integrity` equals the tarball's actual sha512, and that both match the `.sha256` file.
  - The tarball's `package.json` may have no `bin`, `dependencies` or `optionalDependencies`, and the tarball has no
    root `binding.gyp`.
  - Before a release, the tarball is rebuilt on a second machine and compared. If it differs, the release records "not
    reproducible".
  - The PR proposes `CODEOWNERS` for `app/vendor/**`, `native/**` and `scripts/pack-keystore.sh`. The owner sets
    branch protection; no repo settings are changed. Signing is optional and not planned.
- **Residual:** the binary is built on a workstation. The hash proves the source is fresh, not where the binary came
  from.

## 6. Tests

### Core

- `sessionRepository.test.ts` (ported), plus:
  - the guard is false at write time → no save, write-back or clear;
  - an acknowledged session → `skipped`;
  - the chain is not held during `resume`: a `clear` queued while `resume` is pending runs before it returns;
  - `clear` runs after a queued save.
- `storedSessionCodec.test.ts`:
  - the round trip;
  - each field refused: a bad address, a blank or unsafe token, bad IDs;
  - another version → none;
  - a malformed payload → none;
  - the encoded text is the only `reveal` (the scan).
- `sessionRepository.test.ts`, more:
  - `save` and `clear` return `previous` when it has another token, and null when it has the same token;
  - an undecodable payload is cleared as a blob fault;
  - an address that needs a cleartext yes → `skipped`.
- `deviceId.test.ts`: it moves to an in-memory `DeviceIdStore`, with the same cases.

### `app/src/keystore/` (fake native module, fake `KeyValueStore`)

- `BlobCodec` cases.
- Store:
  - the round trip;
  - a missing key on save deletes the leftover first;
  - a load with no blob makes no key call;
  - a corrupt header → blob deleted;
  - `badTag` → blob deleted;
  - `keyMissing` or `keyInvalid` → key and blob deleted;
  - `failed` deletes nothing;
  - a refused seal or RNG → nothing written;
  - a failed `removeItem` → `deleteKey`;
  - no call throws;
  - nothing stored contains the token, its base64 or its UTF-8 bytes.
- **Native timeout:** a call that never settles → `failed` after `NATIVE_TIMEOUT_MS`. A late result is ignored: a
  late `seal` never reaches `kv.setItem`, and a late rejection is caught.
- `unavailable` from `seal` mid-session → `notSaved`, nothing written, the blob untouched unless it holds another
  token (then removed, best effort, and that session revoked).
- **Error leak:** a thrown `Error` whose message holds a synthetic token reaches no result, trace, console call or
  storage call.
- Selection:
  - concurrent first calls decide once;
  - a missing module or a contract mismatch → `console.error`;
  - `failed` is not cached;
  - `unavailable` is cached;
  - `software-refused` is traced;
  - the fallback never reads the blob;
  - it removes the blob only on an explicit save or clear;
  - a transient probe removes nothing;
  - the fallback's `load` is always none, and its `save` keeps no copy;
  - the device ID is untouched.

### `sessionService.test.ts`

- Save versus sign-out: a save has started, sign-out runs before it reaches the store, and no blob is left.
- Sign-out, then an immediate new sign-in: only the new session is stored.
- **Sign-out while a restore is in flight:** the restore holds and writes nothing, the clear removes the blob, and the
  stored token is revoked once (through `revokeStored`).
- **A different user signs in over a blob kept from an offline restore:** the previous stored token is revoked once.
  The same user, with the same token, causes no revoke.
- A dropped restore calls `server.forget`.
- The revoke starts before the clear settles (a clear that never settles still sees the revoke called); the revoke
  still runs when the clear fails.
- Clear and revoke both fail → `signout:incomplete`, and no retry.
- A superseded restore (a sign-in, demo data, `close`, or after `resume` returned but before `hold`)
  writes, clears, holds and revokes nothing. It is tested for the write-back, the unreadable clear, and the expiry and
  mismatch clears. A revoke spy fails the test if the path goes through `store()`.
- A restore that meets `SessionAlreadyHeld` → dropped and forgotten, no revoke.
- There is exactly one `holder.set` call site (a source scan).
- `RESTORE_DEADLINE_MS` passes → `Unavailable`, and a late `Restored` is dropped.
- A double mount (`close` then `reopen`): only the second restore holds.
- The rewritten `attempts.test.ts` close cases (§3).

### Composition

- Production wiring uses neither `InMemorySecretStore` nor `memoryDeviceIds`; the device ID goes to `DEVICE_STORE`.

### App

- `loading` with "Signing in..." while restore is pending, then sign-in, or the load.
- No `setScreen` after an unmount or a superseded restore.
- Back on the failed screen signs out (the blob is cleared).

### `noStorage.test.ts`, exactly

- **End-to-end:**
  - It wires through `createAppServices`, with a fake native module (keystore path) and a spying fake `KeyValueStore`
    in place of `DEVICE_STORE`.
  - It signs in, loads, then runs `await service.signOut()`.
  - The web-storage spies and the direct AsyncStorage mock are never called.
  - Every value written to the fake `KeyValueStore` is free of the token, its base64 and its UTF-8 bytes. The device
    ID entry is allowed.
  - After sign-out the session key is gone.
- **Source scan:**
  - The scan (and the reveal scan) walks all of `app/src` except `types/` and the leftover `app/src/secrets/`, which
    is excluded by name and never opened.
  - The banned pattern still applies to all of them, except that the single file `storage/deviceStore.ts` may name
    AsyncStorage.
  - `keystore/` must not name it: it reaches storage only through the injected `kv`.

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
9. The seal, open and probe times on the floor stick. **These set `NATIVE_TIMEOUT_MS` and check
   `RESTORE_DEADLINE_MS`.**
10. A Release vpkg has the module linked. A debug build of the same commit shows no `keystore:module-missing`.
11. Whether `crypto.getRandomValues` exists on the stick's Hermes (for the device ID).
12. **Non-export:** the key's exportability reads false, and an export attempt fails.
13. **Cross-app isolation:** a second test app with another package ID cannot get the key by its alias.

Synthetic or throwaway test-server data only. No token, URL or address is logged.

### Two faults in a row (crypto-file store)

A save whose final removal of the old slot fails leaves two records (an older one beside the newest). If the newest then rots
(stops authenticating) before the next launch, `load` wipes it and returns the older one: that older record is an earlier save: its token
was revoked as `previous` when a sign-in replaced it (so the server refuses it and the repository clears it on
`SessionExpired`), or it is the same session. Accepted: it needs two independent faults.

## Decisions on sign-out and leftovers (#262, approved by Phil)

1. **A failed or unanswered server revoke still deletes the local token.** The store is cleared whatever the revoke did, and the
   sign-out is **always incomplete** when a held session's revoke failed or went unanswered (`SessionService.signOut` resolves
   to `"incomplete"` and traces `signout:incomplete`). Server revoke stays best effort and is not retried. Signing out with
   nothing held is complete. The same holds for a stored session the sign-out removes that was not the held one (a sign-out during
   a restore): its revoke is awaited and counts, and a token deleted with no confirmed revoke is an incomplete sign-out.
2. **An unreadable crypto-file leftover is wiped, and a sign-out reports incomplete ONCE.** It cannot be read (after one more
   read, in case of a hiccup), so it cannot be revoked; the first save or clear that meets it deletes it unrevoked. A clear
   (sign-out) that meets it reports incomplete; a save returns its own result and the wipe is traced as
   `leftover:wiped-unrevoked`. The next one finds nothing and
   is clean. It is not kept, and it does not make every sign-out incomplete for ever (`CryptoFileLeftovers.retire` returns
   `"unread"`).
3. **Which keystore state uses which store.** The native module (`doAvailable`, `StationBreakKeystore.cpp`) reports a keystore that is
   not there at all (`NotSupportedError` on the stick) as status `unavailable` with level `none`, and one that is PRESENT but not
   accepted as status `unavailable` with its level (`software` or `unknown`); it never reports a refused level as `ok`. So the
   LEVEL decides: no module, a probe rejecting `unavailable`, or status `unavailable` at level `none` -> the crypto-file
   backend; status `unavailable` (or `ok`) at a software, unknown or any other level, or a module speaking another contract
   version -> the store that keeps nothing (memory only, the session is never stored, nothing is written; a leftover is
   handled as below). #261 routed every status `unavailable` to the crypto-file backend, which stored a refused device's token
   on disk with its key beside it; that is fixed here (found in review of #272).
4. **The orphan path is unchanged:** a leftover found beside a different keystore session is revoked (started, not awaited)
   and then deleted.

A record that parses but cannot be opened (the store's load fails and the repository knows nothing of it) is wiped by a sign-out,
but nothing could revoke its token, so `SessionRepository.clear()` reports `cleared: false` (incomplete) that once; the next
sign-out finds the store empty and is complete. A clear that can revoke the session it knows is complete.

## Decision: token only, AES-256-GCM, a fresh 12-byte IV per write, app-private /data (#262, Phil)

Phil's decision on how the session is stored: **store only the Jellyfin access token, never the password; encrypt it with AES-GCM through
`@amazon-devices/keplercrypto` under a fresh 12-byte IV for every write; persist it to the app-private `/data` folder through
`@amazon-devices/kepler-file-system`; the key lives in `/data` too, because the private keystore returns `NotSupportedError` on the stick
(Amazon community thread 29745).** This is the crypto-file backend of §4b, which is what the stick uses; nothing in the code changed for this
note, which records the decision and what pins it. It does not touch the numbered decisions above (sign-out, leftovers, which keystore state uses
which store, the orphan path) or the architecture follow-ups.

Where each point is true (main at the time of writing) and the test that pins it:

| Point | Code | Pinned by |
| --- | --- | --- |
| Token only, no password persisted | `encodeStoredSession` (`packages/core/src/model/storedSessionCodec.ts`) seals `{version, userId, token, serverId, address}`; the password reaches the client as a byte-array copy that `SessionService.signIn` zero-fills after the call (the input string itself cannot be wiped and stays until garbage collection); nothing of it is persisted | `storedSessionCodec.test.ts` (the exact key set); `revealScan.test.ts` (who may read a token); `tokenOnlyStorage.test.ts` (no file, device-store write or printed line holds the password in any form; the opened record has exactly those five keys and no password); `noStorage.test.ts` (the native keystore path: no write or printed line holds the password, and the sealed value is opened with the native key to the same five keys and no password); the password check looks for plain text, the decimal byte list, hex and base64 at every alignment (`holdsSecret`, itself tested) |
| AES-GCM | `keplerCryptoPorts.ts`: AES-256, GCM context, tag length 128 bits, the key name as additional data | `keplerCryptoPorts.test.ts` ("seals with AES-256 GCM ...") |
| A fresh 12-byte IV per write | `CryptoFileSessionStore.seal`: `randomBytes(IV_LENGTH)` (12) from `Crypto.getRandom` only, `firstUse` refuses a nonce among the last 256 this process used; the port refuses any other length; every save also makes a fresh key | `cryptoFileStore.test.ts` (distinct nonces and keys per save; a repeating source seals nothing; no `Math.random`); `tokenOnlyStorage.test.ts` (three sign-ins through the app wiring: three 12-byte IVs and three keys, all distinct) |
| `/data` through kepler-file-system, the key beside the blob | `platform/filePort.ts` (`DATA_DIR = "/data"`), the record file `{v, n, k, b}` per slot in `cryptoFileStore.ts` | `cryptoFileStore.test.ts` (record keys, 32-byte key); `tokenOnlyStorage.test.ts` (the record is under `/data` and opens with the key in the same record) |

The honest limit stays what §4b says: the key beside the blob is obfuscation against a casual read of the file, not a hardware-backed store. A fresh IV and a fresh key per write protect against a repeated nonce, not against anyone who can read `/data`: they read the key and the blob together. That `/data` is app-private is assumed here from Amazon's documented approach (forum t/29745), not shown by a device check.

Debug-build fact, for completeness: a DEBUG build can carry a sign-in preset (`app/src/signin/debugPreset.local.ts`, git-ignored, filled by
`app/scripts/debug-preset.js` for the throwaway test server only; `docs/debug-signin.md`), and that file holds a throwaway account's password in
cleartext inside a debug bundle. A release build never requires it (`debugPreset.test.ts`: it is required only by `App.tsx`, only under the literal `__DEV__`, which a release bundle folds away; and `prebuild:release` empties it) and `releaseBundle.test.ts` checks the release bundle does not name it. `prebuild:release` runs only through `npm run build:release` (or `npm run build`); a bundle built directly relies on the `__DEV__` fold alone. It is a build
artefact, not something the app stores at run time.

**Open question for Phil.** "Token only" can mean two things. If it means *no password* (never stored, never logged, never in the blob), it is
met and pinned above. If it means *literally nothing but the token*, it is not met: the sealed JSON also holds `userId`, `serverId` and `address`,
which are not secrets but which a restore needs (the server it talks to, and whose session it is). Two more things are kept outside the sealed record, in the device's plain key-value store: the server address as typed (`stationbreak.server.v1`, so the sign-in field can show it; it survives a sign-out) and the device id (`stationbreak.device_id`). Reading it as "no password" is what the code
and these tests assume; if the stricter reading is wanted, the restore would need another source for the address and the ids, which is a behaviour change and a separate decision.

## Persistent login: launch routing (checklist 2)

A launch asks `SessionService.restore()`, which answers (the Fire app's `LaunchRouter`, `RestoreOutcome`):

| Result               | Meaning                                                                                                 | Screen                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `held`               | the stored session is confirmed (probe, binding, `Users/Me`) and held                                   | the lineup loads                                                                                      |
| `signedOut`          | nothing stored, or a sign-in / demo data / sign-out came first                                          | sign-in, address filled in                                                                            |
| `refused(error)`     | the server refused it (`SessionExpired`, `ServerMismatch`); the record and the proxy cookie are cleared | sign-in, address filled in, one line why (Fire's words)                                               |
| `unavailable(error)` | the server could not be asked, the 20 s deadline passed, or the restore threw; the record is KEPT       | "Can't connect to your server" with Retry (asks again) and Change server (sign-in, address filled in) |

The token goes only where the stored session's own address and server ID say (the client's binding): a probe that lands on
another origin is `unavailable` and no token is sent. The server's address is a separate plain setting
(`stationbreak.server.v1`, `session/serverSetting.ts`): scheme, host, port and subpath, no secret, never logged, written only
after a sign-in succeeded (the address the probe landed on), kept through a sign-out and a refusal, replaced by the next
sign-in. It only fills a text field: what is typed goes through the same probe, cleartext gate and origin check as any typed
address, so an http address is remembered but the yes is asked again, and a setting that does not read back as a valid address
is no address. It never makes a session storable: sessions over http are still not stored.

A held restore is read-only: it writes no address. An install that has a stored session but no address (one that predates the setting) opens
sign-in with an empty field until its next sign-in. A sign-in waits at most 2 s for the address write before holding its session,
and an address may be written for a sign-in that is then superseded or cannot be held (the server accepted the credentials; no
secret is involved).

## Keys in the device store (plain `DEVICE_STORE`)

Pinned by `noStorage.test.ts` and `noCustomChannels.test.ts`; a new key is a deliberate change.

| Key                          | Holds                                                                                                                    | Secret?                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| `stationbreak.device_id`     | the device id                                                                                                            | no (it names the device, ADR-0006) |
| `stationbreak.secret.<hash>` | the sealed session blob, when the native keystore holds the session (the crypto-file backend writes files, not this key) | sealed                             |
| `stationbreak.server.v1`     | the last signed-in server's address: scheme, host, port, subpath, `viaFallback`                                          | no secret; see the decision below  |
| `stationbreak.libraries.v1`  | the libraries the viewer chose: a server id, a user id and library ids (no secret; `libraries/librarySelection.ts`)      | no                                 |
| `stationbreak.channels.v1.…` | the viewer's channel choices                                                                                             | no                                 |
| `stationbreak.tracks.v1.…`   | the viewer's audio, subtitle and version choices                                                                         | no                                 |

**Decision note (DECIDED: Phil chose A, plain storage, like Fire): the server address is kept in the plain key-value store.** Fire keeps its
server record in a plain settings file (`FileServerSettings`; "a pin is not a secret, so this lives in settings, not the secret
store") and keeps it through a sign-out. The host stays redacted in logs and inspect output (`serverAddressToString`), and core's comment on `encodeStoredAddress` is narrowed to match: the address is configuration, not a credential, and the secure-store-only rule applies to a record that holds any credential or secret (an access token, a Quick Connect secret, a password), the stored session being one; an address itself cannot carry one (`checkServerAddress` refuses userinfo and a query or fragment, pinned in `serverAddress.test.ts`). It is reversible in one place: `app/src/composition.ts` builds it as `new ServerSetting(kv)`, and the setting needs only a
`KeyValueStore`, so passing another store (or deleting the setting) moves or removes it. Keeping it in the secret store instead
would need a second sealed key in the keystore and crypto-file stores, and gives no prefill on a refused-keystore device.
