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
  canonical 32-hex ids, at most 200, never empty) and fails closed. No secret, never logged.
- **How it feeds the lineup:** `ServerLineupSource` intersects the stored ids with what the server lists now. It can only NARROW
  what loads: an id the server no longer has is ignored, an id that was never listed never widens it. When none of the chosen
  libraries is left, NOTHING is read (not even the collections): an empty lineup flagged `selectionEmpty`, and the App shows "None
  of the libraries you chose are on this server any more." with Choose libraries (the stored choice stays until a new one is
  saved) and Back.
- **A refused session at the listing** (`SessionExpired`, `ServerMismatch`) signs out and opens sign-in with Fire's one line why.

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
