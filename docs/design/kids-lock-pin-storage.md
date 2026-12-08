# Design note: where the Kids Mode lock keeps its PIN and lockout on Vega

Status: for crew:security and the owner, **before any lock code**. Docs only; nothing here is built. It follows the Fire
(reference) app, which is the spec (the owner's standing rule: every difference needs the owner's say). Tracked in #94.

Reference, read only at `9c7578b2` (`git -C ../stationbreaktv show 9c7578b2:<path>`):

- `core/domain/src/main/kotlin/tv/stationbreak/core/domain/kids/KidsLock.kt` (the state, the results, the interface)
- `.../kids/KidsLockStore.kt` (`KidsLockRecord`, `PinHash`, `UNREADABLE`, the store port)
- `.../kids/PinKidsLock.kt` (`LockoutPolicy`, `PinHasher`, the lock, the clock rules)
- `.../kids/MonotonicClock.kt`
- `data/settings/src/main/kotlin/tv/stationbreak/data/settings/kids/DataStoreKidsLockStore.kt` (the Fire store)
- `docs/guide/mature-content.md`, section "Kids Mode and its PIN" (what the viewer is told)

Already ported: the number rule (`packages/core/src/kids/kidsLockState.ts`). Not ported: everything below.

## 1. What the Fire app does (the spec)

- **The record** (`KidsLockRecord`): `enabled`, `cap`, the PIN as `PinHash` (salt, hash, iterations; never the PIN),
  `failures` since the last right PIN, and the lockout: `lockedAtMs`, `lockedUntilMs` (wall clock) and
  `lockedAtElapsedMs` (a monotonic reading). One record per device, never sent anywhere, never backed up
  (`noBackupFilesDir`); clearing the app's data clears it. The lock is its only writer.
- **The hash:** PBKDF2 with HMAC-SHA1, 10,000 rounds, a 16-byte random salt, a 160-bit key, compared in constant time.
  The code says it plainly: a four-digit PIN has 10,000 values, so the hash does not hide the PIN from someone who can
  copy the file. The lockout is the real defence, and it stops guessing on the TV only. It is "a cabinet lock, not a
  security boundary".
- **The lockout:** every 5th wrong PIN in a row starts one, 30 s first, doubling, never over 1 h
  (`LockoutPolicy`). A wrong PIN is **counted on disk before it is checked** and cleared after a right one, so stopping
  the app mid-check wins no free try.
- **Failing closed:** a record that cannot be read gives `UNREADABLE` (lock on, narrowest cap, no PIN), so nothing can
  turn it off and no PIN can be set over it. A record lost after a PIN was set also reads as `UNREADABLE`: an empty
  "armed" marker file is written and synced **before** the first PIN's record, and a record with no PIN beside the
  marker is unreadable, not "no PIN yet". A store that cannot be written checks nothing (`Unavailable`).
  Only clearing the app's data on the TV removes an unreadable lock.
- **The clocks:** a lockout is timed by the wall clock (it survives a restart) and by a monotonic clock
  (`SystemClock.elapsedRealtime`, since boot, counting sleep) so that setting the wall clock forward does not end it.
  Within one boot the remainder is the larger of the two; a clock set back restarts the lockout from now; after a reboot
  only the wall clock is left, which the code documents as an accepted weakness.
- **Turns:** every call takes one mutex, so two PIN entries never race the count.

## 2. What Vega gives us (checked in the docs, not on a device)

| Need | Vega | Note |
| --- | --- | --- |
| Persist a small record | **Files in `/data` through the file port** (`kepler-file-system`, `app/src/platform/filePort.ts`), two slots per key (`app/src/kids/slottedFileStore.ts`). Not AsyncStorage, and not `deviceStore` (it picks AsyncStorage or files once per run and falls back to files when the native module will not load, so a lock armed in one backend read as never used in the other). | Unencrypted, app-private. One file write at a time; **no multi-key atomicity**, no replace-over-existing on the stick (remove then write), no fsync call. |
| Seal at rest | the keystore module we built (`docs/native-keystore.md`), AES-256-GCM, non-exportable key | **Unverified on a device**: the virtual device has no private keystore, and it is not wired in. |
| PBKDF2, random bytes | `@amazon-devices/keplercrypto`: `Crypto.makePbkdf2ContextBuilder()` (hash algorithm, iterations, salt), `getDigestAlgorithmByName`. `new Crypto().getRandom(length)` (the **instance** method, `Promise<number[]>`, in the 2.1.4 typings and the Vega 2.0 docs: an earlier version of this note said there is none; that check looked for a module export, which does not exist, and not the method) | **A new dependency** (not in `app/package.json`). Whether SHA-1 / SHA-256 are in `getSupportedDigestAlgorithms()` is to be read on a device. |
| Secure random bytes (the salt) | **Measured on the Fire TV stick** (Vega OS 2.0, debug build of main 86c5ee4, 2026-11-22): `crypto.getRandomValues` is undefined in Hermes (only `Math.random` exists), the private keystore fails with `NotSupportedError`, and `keplercrypto` 2.1.4 imports fine and exports no module-level `getRandom` (`typeof` is undefined: **that was a check of the module, not of the `Crypto` instance method `getRandom(length)`, which the typings and docs document and which the session-store backend, #60, now uses**; **to be re-measured on the stick**). The salt source is therefore `new Crypto().getRandom(16)`, checked byte by byte (see `docs/design/secret-store.md` §4b); the generated-key path (`makeSymmetricKeyBuilder` + `buildGenerated` + `exportRaw`) is the second choice | **The device check is whether `new Crypto().getRandom(16)` works on the stick and differs across launches.** `Math.random` is never a source. |
| Constant-time compare | none named in the docs | Write one (compare all bytes, no early exit); a test pins it. |
| Monotonic time | JS `performance.now()` (not documented as boot-relative; assumed to restart with the app) | Probably resets when the app restarts, so it is **weaker than the Fire's boot clock**. A boot-time source is not documented in the JS APIs; the native keystore module (C++) could read one. Device check. |
| Platform parental controls | the Vega Parental Controls API exists (not studied here) | It is a different product (the OS's own controls), not a copy of the Fire lock. Owner decision, see 6. |

## 3. What must be stored (the same fields as the Fire)

`enabled`, `cap` (kids / family / teen), the PIN hash (salt, hash, iterations), `failures`, `lockedAtMs`,
`lockedUntilMs`, `lockedAtElapsedMs`, and the "armed" marker. Never the PIN, in a record, a result, a state or a log (the
lock reports event **names** only: `KidsLockEvent` in the Fire: `PinSet`, `WrongPin`, `LockedOut`, `StoreFailed` and so on).

## 4. Proposal

1. **Store: a plain key-value record in files, always, in two slots (AsyncStorage and `deviceStore` are not used for the lock), as
   the Fire uses its own plain, no-backup file.** One JSON text under one key (`stationbreak.kidslock.v1`), the armed
   marker under a second key (`stationbreak.kidslock.armed`). Each key is two files, `/data/<key>.ks0` and `.ks1`, holding
   `<sequence>:<length>:<text>`; a write goes to the slot that does NOT hold the newest value, so the newest is never
   touched until the new one is whole, and a torn slot (its length does not match) is ignored. So a crash of the app never
   leaves no record, and the backend can never change under the lock. A device whose file system cannot be loaded gets a
   store whose every call rejects, so the lock reads `UNREADABLE` (on, narrowest, no PIN) for the whole run.
   **`/data` persistence is now the key assumption:** if the files do not persist (an update, a reboot, a platform wipe),
   the lock reads empty (never used), which is lock off with no PIN. Reasons for plain files: the record is not a secret
   the Fire protects either (the hash is of a four-digit PIN and says so), and sealing it needs a native path that no device
   has run. Sealing the record with the keystore is an **option for later** (tamper evidence, not a boundary; MUST 8
   unchanged) and does not change the store port; it is not part of the first version. MUST 1 holds in substance: the
   store's own reads reject on any failure, and no fallback path exists.
2. **Fail closed, as the Fire:** a read that fails, or text that does not decode, is `UNREADABLE` (on, narrowest, no PIN);
   a PIN-less record next to the armed marker is `UNREADABLE`; a write that fails is `Unavailable` and changes nothing.
   Order of writes: the marker first (and read back), then the record; a record write that fails takes the marker back.
   The file store has no transaction across keys, so a crash between the two leaves a marker and no record: that is
   `UNREADABLE`, the safe side. A *lost marker with a record present* is the normal state and is fine.
   **Consequence to accept:** on Vega, "clear the app's data" is the only way out of an unreadable lock, as on the Fire.
3. **Counting before checking** (as the Fire): write `failures + 1` (and the lockout it starts) first, then derive and
   compare, then clear on success. Because file writes are not atomic with the app's death, the same
   guarantee holds only if each step awaits the write. **This holds against a crash of the app, not against a power cut:**
   there is no fsync call, so a power cut right after a wrong PIN can roll the newest write back and a child could regain
   an attempt at the cost of one reboot. If the device shows such rollbacks it is recorded here as an accepted cabinet-lock
   limit (the Fire's `DataStore` has the same shape after a hard power loss).
   **One runtime writes:** only the UI runtime may write the lock files (it owns the lock's turns and the count); a headless
   runtime (section 8, entry point 5) only reads the stored record, through the same decoder, and never calls `createKidsLock`'s
   write operations. `app/src/kids/lockKeysUse.test.ts` pins who may import the lock's platform wiring.
4. **Hash: the platform's PBKDF2** (`keplercrypto`), never our own implementation (the repo rule: the platform library
   first; a hand-roll needs a measurement or a written non-fit). HMAC-SHA1, 10,000 rounds, to **match the Fire's format**
   so a future import is possible; SHA-256 with more rounds would be stronger, but the Fire is the spec, and the
   difference is the owner's. The 16 salt bytes come from `new Crypto().getRandom(16)` (the `keplercrypto` instance method; the generated-key path `makeSymmetricKeyBuilder` + `buildGenerated` + `exportRaw` or a native call are the alternatives), **never `Math.random`**
   (the only random source Hermes has). If there is no secure source, the module is missing or it throws, the PIN
   operations return `Unavailable` (no fallback hash, no plaintext, no weak salt). No `keplercrypto`-free fallback. (#60's session store now uses `keplercrypto` too, with Phil's go: `secret-store.md` §4b.)
5. **Clocks:** the wall clock from `Date.now()`; the monotonic reading from `performance.now()` **for now**, with the
   Fire's rules applied (a reading that went back is a restart, so only the wall clock is used). This makes a lockout
   endable by restarting the app and setting the clock forward, which the Fire allows only across a reboot. It is the one
   place Vega is weaker; the fix is a boot-time source from the native module, decided after a device check.
6. **Turns:** one promise chain (a mutex) around every lock call; the store reads inside it.
7. **No PIN anywhere outside the lock:** the UI hands a four-character string to the lock and gets a result; the string
   is never kept in React state past the entry, never logged (`CONVENTIONS.md` privacy), and the pad shows dots.
8. **Reset and idle fallback:** the Fire has two more behaviours that read or write this record, both newer than this
   note's reference pin: a PIN reset through a server administrator's Quick Connect approval (reference `1cc976b8`, #1061)
   and an idle fallback (reference `85d18d87`, #1060). Each is a later, separate part with its own review and **a decision
   for Phil** (section 10, items 5 and 6, which hold what the Fire does, where it lives and what blocks it on Vega). Until
   the reset exists, a forgotten PIN is cleared by clearing the app's data (the Fire's own text before that commit).

### 4a. Invariants from the security review of the number rule (to be built in and tested)

These come from crew:security on the lock state (PR #239) and bind every later part:

1. **No state before the stored lock is read.** The lock exposes an "unknown" state (a distinct variant, not a default
   `{ enabled: false }`), as the reference emits nothing until the record is read. Anything that decides visibility treats
   unknown as on at the narrowest cap.
2. **A lock that is on with no readable PIN makes `setPin` return `AlreadySet`**, so a new PIN can never be what turns the
   lock off. The store's mapper reads a missing, mistyped or unparseable `enabled` as **on**, a bad cap as kids, and builds
   the state **field by field**, never by spreading stored JSON (so no inherited or extra field gets in).
3. **`enabled: true, pinSet: false` is representable** (a damaged record): `enable()` refuses without a PIN, and `disable`
   and `setCap` go through `verify` like the reference.
4. **`Unavailable` is never read as `Ok`:** every result is handled by an exhaustive `switch` with a `never` default, so a new
   result is a compile error, never a silent pass.
5. A salted, slow hash; a constant-time compare; the wrong-PIN count and the lockout persisted before the check; the
   lockout on a monotonic clock; the PIN never logged (sections 1 and 4).
6. **`kidsLockAllows` stays the single place that decides visibility.** The wrappers over the guide and the tuner call it and
   nothing else, with the three-argument form `kidsLockAllows(state, number, floor)`: the floor is `ChannelFloors.of` for the channel the number maps to, a number that maps to no channel is denied, and an `offAir` state allows no channel at all; no second copy of the rule, and no screen decides from `cap` or `enabled` by itself.

## 5. Tests the code will carry (ported from the reference)

`PinKidsLockTest.kt` (360 lines), `DataStoreKidsLockStoreTest.kt` (215), and the wrapper tests
(`KidsLockedChannelRepositoryTest`, `KidsLockedScheduleSourceTest`), against an in-memory store with fault switches and
fake clocks: the lockout schedule, count-before-check, restart keeps the count, a clock set forward or back, a store that
fails each way, an unreadable record cannot be unlocked or set over, the armed marker, constant-time compare.

## 6. Decisions needed, and checks that need a device

Owner decisions (any difference from the Fire is the owner's):

1. Plain key-value store for the record (proposal) **or** sealed with the keystore from the first version.
2. HMAC-SHA1 / 10,000 (the Fire's format) **or** a stronger Vega-only choice.
3. Whether the Vega OS's parental controls are in scope at all (the Fire has none to copy).
4. Accepting the restart weakness of `performance.now()` until a boot clock exists.

Device checks (the testing session, after the owner's go): the digest algorithms `keplercrypto` supports and the time
10,000 rounds of PBKDF2 take on the stick (a PIN answer must not feel slower than the Fire's; the owner sets the budget); whether the lock's `/data` files survive a force-stop, an app update and a reboot; whether a boot-time clock is reachable; **which `keplercrypto` call yields secure random bytes, and that they are not constant across launches** (two launches, two salts that differ).

## 7. What the code parts will be (each its own small PR, crew:security on every one)

1. `PinHash`, `KidsLockRecord`, `UNREADABLE`, `LockoutPolicy` (pure, with their tests).
2. The store port, an in-memory store with fault switches, and the key-value store implementation with the armed marker.
3. `PinHasher` over a `PbkdfCrypto` port (the platform module behind it, faked in tests), constant-time compare.
4. `PinKidsLock` (the turns, count-before-check, the clocks) with the ported tests.
5. The wrappers that apply the number rule to the guide and the tuner (`KidsLocked*`), and the UI spec for the cap row
   and the PIN pad (a docs PR citing the Fire's `GuideSettings*`, `KidsPin*`, `ChoiceShown` and strings).

## 8. Binding requirements (security review)

From crew:security on this note (verdict CONCERN, no BLOCK; the plain key-value store and the Fire's format are the right
v1 default, the risks are in the details below). Each is a **MUST**, mapped to the test or device check that proves it.
They bind every code part in section 7.

| # | MUST | Proved by |
| --- | --- | --- |
| 1 | The kids store passes storage errors through. It does not use `deviceStore` or any path that turns an error into `null` or falls back to another backend; a read error on **either** key (record, armed marker), on its own, is `UNREADABLE`. | A test with a store that throws on each key separately, and a test that the store does not call the swallowing path. |
| 2 | **No code other than the lock deletes the record or the armed marker**: not sign-out, reset, cache clear, a migration, a prefix delete. The marker has a permanent, unversioned key outside any wiped prefix. | A test that runs every existing clear, sign-out and wipe path (and any prefix delete) over a store holding both keys and finds both still there. |
| 3 | **Strict decode, no coercion.** `typeof` checks; a fixed key set; counts and times are finite, non-negative integers; base64 is strict; the salt is exactly 16 bytes, the hash exactly 20; iterations are on an allowlist (exactly 10,000); the version is known; the cap is one of the three, read through an explicit rank map. Anything else is `UNREADABLE`. | Fuzz tests: wrong types, `NaN`, `Infinity`, negatives, floats, extra and missing fields, truncated JSON, wrong lengths. |
| 4 | **Any inconsistent record is `UNREADABLE`, even with the marker present** (`enabled: true` with no PIN, a lockout with no count, and so on). A marker read error with no record is `UNREADABLE`. The marker is removed **only** in the first-PIN failure path. | Tests per inconsistency; a test that no other path removes the marker. |
| 5 | A correct PIN during a lockout returns `LockedOut` **without running the hash and without touching the count**. | A test with a hasher that fails the test if called, and a count that must not change. |
| 6 | The unknown/loading state and `Unavailable` **deny at every playback entry point**, enforced where playback is resolved or a channel is tuned, not only where lists are built. | One test per entry point (below). |
| 7 | The monotonic reading is stored with a **session or boot id** next to `lockedAtElapsedMs` and trusted only when the id matches; otherwise the lockout restarts from now (fail closed). Do **not** assume `performance.now()` resets on an app restart (it may be boot-relative). The wall clock is `Date.now()` (epoch), so a time-zone change must not matter. | A test with a changed id, a test with a time-zone change, a clock set forward and back. |
| 8 | **No keystore sealing in v1**: it can brick the lock if the key is lost or the module throws `NotSupportedError`. Sealing only after device proof and a written key-loss rule. | Review: no code path reads the keystore module for the lock. |
| 9 | If SHA-1 is not among `keplercrypto`'s supported digests, the hash is SHA-256 at 10,000 rounds with an `alg` field in the record, **never a JS-written hash**. The `alg` is on the strict allowlist (`sha1`, `sha256`). | Device check (digests); a decode test for each allowed `alg`. |
| 10 | The PIN rule is checked **before** hashing, with the Fire's exact rule: `pin.length == 4 && every char is '0'..'9'` (`isPin` in `PinKidsLock.kt`), here `/^[0-9]{4}$/` plus a length check (so a trailing newline or a different digit script never passes). A wrong-length or wrong-character PIN being checked is a wrong PIN and is counted (the Fire's `check` counts it before `isPin` fails); a new PIN that is not four digits is `Invalid`. And the compare returns false on any length mismatch. | Tests: five digits, three, letters, full-width digits, a trailing newline, an empty string. |
| 11 | The kids keys stay out of any debug dump, settings export, crash report and backup. The Fire writes to `noBackupFilesDir`; **what Vega does is not known** and is a device check. | A test that no export or diagnostic path lists them; the device check below. |

### Playback entry points that must deny (6)

Each is to be listed and tested; any that exists in this app or the platform integration is covered, and one that does not
exist is recorded as absent:

1. tuning a channel from the guide, the flip keys and the last-channel key;
2. the first tune on launch and after a resume;
3. deep links and the content launcher (Vega's media content launcher);
4. Vega Live TV integration, the EPG and the channel provider (what the platform shows for our channels);
5. a headless JS runtime, which has **its own state outside the lock's mutex** and must read the stored record itself;
6. voice and Matter launches;
7. recents, search and "continue watching" rows.

## 9. Device checks to add (for the testing session, after the owner's go)

- `keplercrypto`: the supported digests and the time 10,000 rounds of PBKDF2 take.
- **The salt source:** `new Crypto().getRandom(16)` gives 16 secure random bytes (integers 0..255) and two launches give different bytes (the same check as the session store's nonce). Without a working source the lock returns `Unavailable`.
- A wrong-PIN count survives a **force-stop immediately** after the wrong-PIN result, measured on the lock's own two-slot
  files, repeated around the 5th wrong PIN; and a force-stop in the middle of a write leaves a valid record (the older one at
  worst), never `UNREADABLE` and never off.
- **Pull the power right after a wrong PIN**, around the 5th (no fsync: a power cut can roll the newest write back, so a child
  could regain an attempt at the cost of one reboot). If the device shows rollbacks, record it here as an accepted
  cabinet-lock limit.
- `/data` survives an app update and a reboot (it is now the key assumption: if it does not persist, the lock reads empty).
- `kepler-file-system` loads on every target (a device without it reads `UNREADABLE` for the whole run).
- Whether clearing the app's data also clears the server credentials (they must be wiped together with the lock).
- Whether the clock can be set by hand in Vega Settings.
- `performance.now()` across an app restart and across device sleep, and whether a boot id is reachable.
- Whether `/data` (the lock's `.ks0` / `.ks1` files) is excluded from backup (MUST 11); the Fire writes to `noBackupFilesDir`.
- Which headless and Live TV components run in a separate JS runtime.

## 10. Owner decisions, with the guardian's safe defaults

1. **Store:** plain key-value (not sealed). Default: plain.
2. **Hash:** the Fire's format, SHA-1 at 10,000 rounds, with every parameter validated on read (3, 9).
3. **Vega Parental Controls:** out of scope for v1. The viewer guide should tell parents to protect Settings and app
   management with the OS controls; that is a docs difference from the Fire, so it is the owner's call.
4. **Restart weakness:** accepted only if the clock cannot be set by hand; otherwise the session-id fail-closed rule (7) applies
   (cost: up to a one hour wait after five or more wrong PINs).
5. **The idle fallback (Fire `85d18d87`, #1060): decide whether Vega has it.** What the Fire does
   (`core/domain/.../kids/KidsIdleFallback.kt`, wired in `MainActivity.onUserInteraction`, `StationBreakApp`, `KidsLockModule`;
   user text in `docs/guide/mature-content.md`, "Left on and forgotten"): with Kids Mode **off and a PIN set**, once nobody has
   pressed a key for **2 hours**, Kids Mode is turned **on** again at the limit last chosen, with no PIN (it only narrows what
   the TV shows). Any key press restarts the wait; so does turning Kids Mode off. The wait is **not kept on disk** (a process
   that ends starts over, and a TV that was off stays as it was). Idle time is read from the monotonic clock (setting the
   wall clock does not move it); a reading that went back counts as activity; coming back to the foreground looks at the time
   again, since a waiting coroutine does not count the time the TV slept. It cannot tell watching from being away, so a film
   longer than 2 hours watched without a key ends on an allowed channel (the Fire documents this). Kids Mode with no PIN set
   is never turned on this way. On Vega it needs: a hook that sees **every** key press (the guide and the live screen read
   keys through their own `useTVEventHandler`; there is no single activity hook as on Android, so this is a new app-level
   listener, **not checked on a device**), a monotonic reading that survives sleep correctly (`performance.now()` is the
   weak point of section 4, item 5: device check), and `AppState` for the foreground look. Fail-safe direction: any doubt
   means Kids Mode **on**. **Default if Phil says nothing: not in v1** (the lock works without it); if yes, it follows the
   lock itself and shares its clock decision.
   **Built** (`packages/core/src/kids/lock/idleFallback.ts`, `app/src/kids/useKidsIdleFallback.ts`), matching the above, with one
   difference: idle time is the larger of the monotonic and the wall-clock time since the last key, because `performance.now()` is not
   known to count sleep (a wall clock set forward only narrows; one set back is ignored; a stick that wakes with a stale clock before it syncs could turn the mode on at once, which only narrows, and with no monotonic clock and the wall clock set back the fallback never fires). Still not checked on a device: that
   `useTVEventHandler` is called for every key, and the clocks across sleep.
6. **The PIN reset by a server administrator (Fire `1cc976b8`, #1061): decide whether Vega has it.** What the Fire does
   (`core/domain/.../kids/KidsPinRecovery.kt`, `KidsPinReset`, UI `feature/guide/.../GuideKidsPinReset.kt`, text in
   `docs/guide/mature-content.md`, "If you forget the PIN"): the PIN pad offers **Forgot PIN?** under Delete; it shows a
   Quick Connect code; one of **this TV's own server's administrators** approves it in Jellyfin; the PIN is then cleared and
   Kids Mode is off (the limit is kept). Only an administrator counts (`approver.isAdministrator`; anyone else changes
   nothing); the request goes to the address the TV is signed in at and nowhere else; the session the approval creates is
   **never kept**: it is revoked at once unless the server returned the TV's own token. The steps end as Done, NoServer,
   NotAdministrator, Expired, Denied, Disabled (Quick Connect off on the server), Unreachable or Unavailable (the lock file
   could not be written; nothing changes). A damaged or missing lock record keeps Kids Mode on and the reset cannot repair
   it. **On Vega this is blocked on two things:** it uses Quick Connect, whose release flag is **OFF** (#46: fetch follows
   redirects on the stick, so Quick Connect over this transport is undecided), and on the **state of Quick Connect on the
   stick** (not checked on a device). It also touches tokens, so it needs crew:security (an approver's session, the
   revoke on every path, cancel on Back) and the Quick Connect code is the same `QuickConnect` flow the sign-in would use.
   **Default if Phil says nothing: not in v1**; a forgotten PIN is cleared by clearing the app's data (on Vega that also
   signs the TV out and forgets the viewer's channel choices, and clearing it is not available while saved sign-ins are off).
