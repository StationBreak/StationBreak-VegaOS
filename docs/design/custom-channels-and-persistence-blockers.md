# Blockers before custom channels or lineup persistence (#90, #232; found in the #222 reviews)

The app creates no custom channel, and `app/src/noCustomChannels.test.ts` fails the moment it starts to (any `"custom"` literal
outside `guide/channelBox.ts`, `addCustom`/`replaceCustom`/`customSource`, a new storage write or a new storage key). Since #463
the app stores the planned lineup on the device as the Fire app does (owner decision #232: the v5 file with the viewer's marks;
`app/src/lineup/`), and the guard allows that one file, `lineup/lineupFileStore.ts`, under the one key family
`stationbreak.lineup.v1.`. CatalogRenumbering is ported (`packages/core/src/engine/lineup/catalogRenumbering.ts`, run by the
planner's refresh), but these findings from its reviews are **not resolved**. A stored lineup makes them reachable without #90: the
planner's refresh turns a starter whose recipe left the catalog into a custom channel, and that channel is now kept in the file.
Each had to be settled before the PR that lifts the custom-channel part of the guard.

**Closed (#748, 2026-12-23).** None of the three can happen to a lineup this app made. For (a) and (b) that is argued from the
app's history, not from a test:

The three were: (a) a stuck old kid custom channel fails open to PG; (b) a moved custom channel with a number override keeps
a hidden default at 34 to 99; (c) a viewer's own channel at 34 to 99 is over-capped to PG.

- (a) and (b) need a kid *custom* channel made before catalog 8. The app has never made a custom channel and only ever wrote
  lineups at catalog 8 or later. A retired kid starter turned custom keeps its `starter:` ID and is held to PG by key
  (`channelCeilings.test.ts`, "a retired former-kid Family key keeps its PG cap").
- (c) is fixed: `ChannelCeilings` caps by number only on built-in channels, so a viewer's own channel at 34 to 99 keeps its
  own ceiling (`channelCeilings.test.ts`, the `custom:mine` cases).

The limits in (a) and (b) are the reference's own. They come back if a lineup is ever imported from before catalog 8.

Not blockers, for the record: a starter with no free number is shelved with no default and is never renumbered again (the
reference does the same); old kid customs take first-free Kids numbers in input order (the reference does the same). The
four reference-side notes for the owner are on #222.
