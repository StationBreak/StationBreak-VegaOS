# Library selection (checklist 3)

The viewer chooses which of the server's libraries the lineup is built from. The Fire app is the source of truth, read only at
the pinned reference `94c4c413`:

- `feature/onboarding/src/main/kotlin/tv/stationbreak/feature/onboarding/libraries/LibrariesViewModel.kt`, `LibrariesScreen.kt`
  (states, defaults, Continue)
- `core/domain/src/main/kotlin/tv/stationbreak/core/domain/LibraryDefaults.kt` (every library ticked except home videos)
- `core/domain/.../ServerSettings.kt` (`loadLibraries`, the selection kept beside the server record)
- `feature/onboarding/.../launch/LaunchRouter.kt` (a restored session with no stored selection opens the picker)
- `data/library/.../FirstSyncRunner.kt`, `StayCurrentRunner.kt` (no selection, no sync) and `app/di/LineupModule.kt`
  (`LibraryCatalogPicker`: the catalog is restricted to the stored ids)
- `res/values/strings.xml`, the `libraries_*` keys (every word on the screen)

## What this build does

- **When the picker shows:** only for a held session with no stored selection, after a sign-in and on a restored launch (as
  Fire). A selection that cannot be read is no selection: the picker, never "everything".
- **The screen:** Loading, LoadFailed + Retry, NoLibraries + Retry, Choosing, Saving, SaveFailed, "Choose at least one library to
  continue.". Defaults: every library ticked except Home videos. An empty choice is never stored.
- **What is stored:** `stationbreak.libraries.v1` in the plain key-value store: `{ v, server, user, ids }`. One selection is kept,
  for one server AND one user; it reads back only for that pair (anything else is no selection), is strictly decoded (exact keys,
  canonical 32-hex ids, at most `MAX_CHOSEN_LIBRARIES` (100, `app/src/limits.ts`), never empty) and fails closed. No secret, never logged.
- **How it feeds the lineup:** `ServerLineupSource` intersects the stored ids with what the server lists now. It can only NARROW
  what loads: an id the server no longer has is ignored, an id that was never listed never widens it. When none of the chosen
  libraries is left, NOTHING is read (not even the collections): an empty lineup flagged `selectionEmpty`, and the App shows "None
  of the libraries you chose are on this server any more." with Choose libraries (the stored choice stays until a new one is
  saved) and Back.
- **Ids:** the server and user ids are normalised as the planner does (`normaliseId`: braces, hyphens, case) before they are
  stored or compared, so a hyphenated, braced or upper-case GUID works; an id that is not a GUID at all can be neither saved nor
  read (the picker each launch; its Continue still works for the run).
- **Limits:** the load's library cap (100) is on what is LOADED, not on what the server lists, so a server with more libraries
  works when the viewer chooses up to 100; the picker will not offer Continue above 100 (a line says so), `save` refuses more,
  and the decoder rejects a stored list longer. (Fire does not cap what it lists or loads.)
- **Collections under a selection:** the server lists box sets across the whole library tree, so with a selection only a
  collection's members that are among what was fetched from the chosen libraries (items, their series and their seasons) are given
  to the planner, and a collection left with none is dropped. (The engine matches a collection's members against the pool's items, so an unknown
  member id never selects anything: what the filter keeps out is the collection and its NAME.) A box set in an unchosen library
  makes no collection and lends no name (tested). Without a selection nothing is filtered.
- **A store that fails to READ the choice** (as opposed to nothing stored) shows "Couldn't read your saved libraries on this TV"
  with Retry and Back, never the picker with wide defaults, which would overwrite a narrower choice on Continue. A device with
  no store at all (every call fails) shows the picker each launch, and Continue applies the choice to that run. With a store whose SAVE fails, the picker stays on "Couldn't save your choice on this TV" and Continue tries again: nothing is applied until it is stored. A read that REJECTS is treated as a failed read.
- **A listing with no library at all** says "This server has no libraries StationBreak can use…" (Fire's line), apart from "None
  of the libraries you chose are on this server any more."
- **A refused session at the listing** (`SessionExpired`, `ServerMismatch`) signs out and opens sign-in with Fire's one line why; a load that says `ServerMismatch` signs out the same way as `SessionExpired`.

## The stored format

`stationbreak.libraries.v1` is `{ v: 1, server, user, ids }` read by an exact-keys decoder: any other shape, version or length is
no selection. The planned "Use my collections" field forces a `v2`; a v1 reader treats a v2 record as no selection (the picker
again, whose Continue overwrites it). The storage is ONE slot: a choice for another user or server replaces the first, so switching
user means choosing again. The same plain-setting pattern (version, exact keys, fail closed, never throws) now exists three times
(device id, server address, library selection): a fourth copy should become a shared helper.

## Collections today (nothing silently changes)

The planner runs with "Use my collections" ON (the lineup default), whenever the collections pass succeeded; a server that cannot
list them gives a lineup without them (`withoutCollections`). There is no switch and nothing stores it; this PR does not change
that. One effect of a selection: only the chosen libraries' items are in the snapshot, so a collection's members that live in an
unchosen library are not in it. The "Use my collections" switch (Fire: `libraries_collections_*`) is a follow-up, once the planner
input and the "takes effect tomorrow" signal are confirmed.

## Not built (follow-ups)

- The "Use my collections" switch.
- A re-pick path: Fire has it in Settings, which Vega does not have, and Kids Mode locks it (held, #232 and the kids-lock code).
- Spec 26's repair record, add pass and expiry: Vega rebuilds the lineup on launch rather than running sync runners.

## Checked in the real code

- Library ids from `libraries()` are canonical (`wire.ts` `decodeLibraries` uses `canonicalOrNull`, lower-case 32 hex), the same
  spelling `Library.id` has and the picker stores, so the raw comparison in `chosenLibraries` cannot make a selection read as gone.
- The failed screen has only Back (it signs out, and the next sign-in reads the stored selection again); there is no Retry there,
  so nothing reuses an in-memory selection.
